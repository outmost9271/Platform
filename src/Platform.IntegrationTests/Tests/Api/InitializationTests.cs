using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Models;
using Platform.Web.Models.Data;
using Platform.Web.Models.Internal;
using Platform.Web.Models.Request.Account;
using Platform.Web.Utils;
using Platform.Web.Models.Request.Info;
using Platform.Web.Services.Cache;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public class InitializationTests(WebApplicationTestFactory factory)
{
    [Fact]
    public async Task PlatformDefaults_AreSeededAndServed()
    {
        using (var cacheScope = factory.Services.CreateScope())
        {
            var cacheHelper = cacheScope.ServiceProvider.GetRequiredService<CacheHelper>();
            await cacheHelper.RemoveAsync(CacheKey.ClientConfig, TestContext.Current.CancellationToken);
        }

        var client = factory.CreateClient();
        var loginResponse = await client.PostAsJsonAsync("/api/Account/LogIn",
            new LoginModel { UserName = "xiaoshae", Password = "Admin@2022" }, IntegrationTestClient.JsonOptions,
            TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, loginResponse.StatusCode);
        Assert.Contains("Platform_Token", string.Join(';', loginResponse.Headers.GetValues("Set-Cookie")));

        var config = await client.GetAsync("/api/Config", TestContext.Current.CancellationToken);
        var configText = await config.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        using var configJson = JsonDocument.Parse(configText);
        Assert.Equal("YIIXCRM", configJson.RootElement.GetProperty("title").GetString());
        Assert.Equal("客户管理系统", configJson.RootElement.GetProperty("slogan").GetString());

        using var scope = factory.Services.CreateScope();
        var globalConfig = scope.ServiceProvider.GetRequiredService<IOptionsSnapshot<GlobalConfig>>().Value;
        Assert.Equal("YIIXCRM 客户管理系统", globalConfig.Description);
        Assert.Equal("YIIXCRM", globalConfig.Platform);
    }

    [Fact]
    public async Task DefaultAdministrator_HasExpectedIdentityAndIsUnique()
    {
        using var scope = factory.Services.CreateScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
        var administrators = await userManager.Users.Where(user => user.UserName == "xiaoshae")
            .ToArrayAsync(TestContext.Current.CancellationToken);

        var administrator = Assert.Single(administrators);
        Assert.Equal(Role.Admin, administrator.Role);
        Assert.True(administrator.EmailConfirmed);
        Assert.Equal("xiaoshae@example.invalid", administrator.Email);
        Assert.Equal("小沙鳄Crocodile", administrator.RealName);
    }

    [Fact]
    public async Task DefaultPost_HasExpectedSummaryAndContent()
    {
        var client = factory.CreateClient();
        var posts = await client.GetFromJsonAsync<PostInfoModel[]>("/api/Posts", IntegrationTestClient.JsonOptions,
            TestContext.Current.CancellationToken);

        var postInfo = Assert.Single(posts!, post => post.Summary == "YIIXCRM 客户管理系统");
        var detail = await client.GetFromJsonAsync<PostDetailModel>($"/api/Posts/{postInfo.Id}",
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);

        Assert.NotNull(detail);
        Assert.Equal("YIIXCRM 客户管理系统", detail.Summary);
        Assert.Equal("项目基于 AGPL-3.0 许可证。", detail.Content);
    }

    [Fact]
    public async Task DatabaseSchema_ContainsOnlyBaseTables()
    {
        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var connection = context.Database.GetDbConnection();
        await connection.OpenAsync(TestContext.Current.CancellationToken);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT tablename FROM pg_tables WHERE schemaname = 'public'";
        var tables = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        await using var reader = await command.ExecuteReaderAsync(TestContext.Current.CancellationToken);
        while (await reader.ReadAsync(TestContext.Current.CancellationToken))
            tables.Add(reader.GetString(0));

        string[] expected =
        [
            "ApiTokens", "AspNetUsers", "Configs", "DataProtectionKeys", "Departments", "Files", "Logs", "Posts"
        ];
        foreach (var table in expected)
            Assert.Contains(table, tables);

        string[] removed = ["Games", "Teams", "GameChallenges", "Participations", "Containers", "Submissions"];
        foreach (var table in removed)
            Assert.DoesNotContain(table, tables);
    }

    [Fact]
    public async Task Favicon_IsEmbeddedAndServedAsWebp()
    {
        var client = factory.CreateClient();
        var response = await client.GetAsync("/favicon.webp", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("image/webp", response.Content.Headers.ContentType?.MediaType);
        var bytes = await response.Content.ReadAsByteArrayAsync(TestContext.Current.CancellationToken);
        Assert.NotEmpty(bytes);
        Assert.NotEqual(new byte[32], SHA256.HashData(bytes));
    }
}
