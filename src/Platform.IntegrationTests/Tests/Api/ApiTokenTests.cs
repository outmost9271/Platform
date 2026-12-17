using Platform.Web.Security;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Models.Data;
using Platform.Web.Models.Request.Admin;
using Platform.Web.Repositories.Interface;
using Platform.Web.Services.Token;
using Platform.Web.Shared;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public class ApiTokenTests(WebApplicationTestFactory factory)
{
    private async Task<ApiTokenResponse> CreateToken(HttpClient client, string name, uint? expiresIn = 1)
    {
        var response = await client.PostAsJsonAsync("/api/tokens", new ApiTokenCreateModel
        {
            Name = name,
            ExpiresIn = expiresIn
        }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var token = await response.Content.ReadJsonAsync<ApiTokenResponse>();
        Assert.NotNull(token);
        return token;
    }

    [Fact]
    public async Task GenerateAndList_WorksAndRecordsUsage()
    {
        var (client, admin, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var created = await CreateToken(client, "Integration token");

        Assert.Equal(2, created.Token.Split('.').Length);
        Assert.Equal("Integration token", created.Info.Name);
        Assert.Equal(admin.Id, created.Info.CreatorId);
        Assert.True(created.Info.ExpiresAt > created.Info.CreatedAt);

        var tokens = await client.GetFromJsonAsync<List<ApiToken>>("/api/tokens",
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Contains(tokens!, token => token.Id == created.Info.Id);

        using var scope = factory.Services.CreateScope();
        var tokenRepository = scope.ServiceProvider.GetRequiredService<IApiTokenRepository>();
        var storedTokens = await tokenRepository.GetTokensAsync(TestContext.Current.CancellationToken);
        Assert.Contains(storedTokens, token => token.Id == created.Info.Id && token.Creator!.UserName == admin.UserName);

        var tokenService = scope.ServiceProvider.GetRequiredService<ITokenService>();
        Assert.True(await tokenService.ValidateToken(created.Token, TestContext.Current.CancellationToken));

        using var usageScope = factory.Services.CreateScope();
        var repository = usageScope.ServiceProvider.GetRequiredService<IApiTokenRepository>();
        var used = await repository.GetTokenByIdAsync(created.Info.Id, TestContext.Current.CancellationToken);
        Assert.NotNull(used!.LastUsedAt);
    }

    [Fact]
    public async Task Validate_RejectsMalformedTamperedAndUnknownTokens()
    {
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var created = await CreateToken(client, "Validation token");
        using var scope = factory.Services.CreateScope();
        var tokenService = scope.ServiceProvider.GetRequiredService<ITokenService>();

        foreach (var malformed in new[] { "", "not-a-token", ".abc", "abc.", "a.b.c" })
            Assert.False(await tokenService.ValidateToken(malformed, TestContext.Current.CancellationToken));

        var parts = created.Token.Split('.');
        Assert.False(await tokenService.ValidateToken($"{parts[0]}.invalid-signature",
            TestContext.Current.CancellationToken));

        var unknownPayload = Base64UrlEncoder.Encode(JsonSerializer.Serialize(new Dictionary<string, object>
        {
            ["jti"] = Guid.NewGuid().ToString()
        }));
        Assert.False(await tokenService.ValidateToken($"{unknownPayload}.{parts[1]}",
            TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task RevokeRestoreAndDelete_ControlTokenValidity()
    {
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var created = await CreateToken(client, "Lifecycle token");
        async Task<bool> Validate(string token)
        {
            using var scope = factory.Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<ITokenService>()
                .ValidateToken(token, TestContext.Current.CancellationToken);
        }

        Assert.True(await Validate(created.Token));

        var revoke = await client.DeleteAsync($"/api/tokens/{created.Info.Id}",
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, revoke.StatusCode);
        Assert.False(await Validate(created.Token));

        var restore = await client.PostAsync($"/api/tokens/{created.Info.Id}/restore", null,
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, restore.StatusCode);
        Assert.True(await Validate(created.Token));

        var delete = await client.DeleteAsync($"/api/tokens/{created.Info.Id}?delete=true",
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, delete.StatusCode);
        using (var scope = factory.Services.CreateScope())
        {
            var repository = scope.ServiceProvider.GetRequiredService<IApiTokenRepository>();
            Assert.Null(await repository.GetTokenByIdAsync(created.Info.Id, TestContext.Current.CancellationToken));
        }
        Assert.False(await Validate(created.Token));

        var missing = await client.PostAsync($"/api/tokens/{created.Info.Id}/restore", null,
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task ExpiredToken_IsRejected()
    {
        var (_, admin, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var scope = factory.Services.CreateScope();
        var repository = scope.ServiceProvider.GetRequiredService<IApiTokenRepository>();
        var tokenService = scope.ServiceProvider.GetRequiredService<ITokenService>();
        var apiToken = new ApiToken
        {
            Name = "Expired token",
            CreatorId = admin.Id,
            CreatedAt = DateTimeOffset.UtcNow.AddDays(-2),
            ExpiresAt = DateTimeOffset.UtcNow.AddDays(-1)
        };
        await repository.AddTokenAsync(apiToken, TestContext.Current.CancellationToken);
        var rawToken = await tokenService.GenerateToken(apiToken, TestContext.Current.CancellationToken);

        Assert.False(await tokenService.ValidateToken(rawToken, TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task BearerAuthorization_IsCheckedByContextHelper()
    {
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var created = await CreateToken(client, "Bearer token");
        using var scope = factory.Services.CreateScope();
        var context = new DefaultHttpContext { RequestServices = scope.ServiceProvider };

        context.Request.Headers.Authorization = $"Bearer {created.Token}";
        Assert.True(await ContextHelper.HasValidToken(context));

        context.Request.Headers.Authorization = $"Basic {created.Token}";
        Assert.False(await ContextHelper.HasValidToken(context));

        context.Request.Headers.Authorization = "Bearer invalid";
        Assert.False(await ContextHelper.HasValidToken(context));

        context.Request.Headers.Authorization = string.Empty;
        Assert.False(await ContextHelper.HasValidToken(context));
    }

    [Fact]
    public async Task TokenManagement_RequiresAdministrator()
    {
        using var anonymous = factory.CreateClient();
        var anonymousResponse = await anonymous.GetAsync("/api/tokens", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        var (userClient, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        var userResponse = await userClient.GetAsync("/api/tokens", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Forbidden, userResponse.StatusCode);
    }
}
