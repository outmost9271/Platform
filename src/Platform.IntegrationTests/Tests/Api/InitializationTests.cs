using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Infrastructure.Cache;
using Platform.Web.Infrastructure.Configuration;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;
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
        Assert.False(configJson.RootElement.TryGetProperty("slogan", out _));
        Assert.False(configJson.RootElement.TryGetProperty("footerInfo", out _));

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
    public async Task NewDatabaseUsesCurrentSchemaAndApprovalSettings()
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
            "ApiTokens", "AspNetUsers", "Configs", "DataProtectionKeys", "Departments", "Files", "Logs", "SalesProjects",
            "RoleGroups", "DepartmentRoleGrants", "CustomerChannels", "ChannelContacts", "CustomerFollowUps",
            "Suppliers", "SupplierContacts",
            "SalesProjectAnalyses", "SalesProjectAnalysisArchives", "ServiceTickets", "MarketingPlans", "DailyReports"
        ];
        foreach (var table in expected)
            Assert.Contains(table, tables);

        string[] removed = ["Games", "Teams", "GameChallenges", "Participations", "Containers", "Submissions", "Posts",
            "ChannelFollowUps", "WeeklyReports", "__EFMigrationsHistory"];
        foreach (var table in removed)
            Assert.DoesNotContain(table, tables);

        await reader.CloseAsync();
        command.CommandText = """
            SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND (
                (table_name = 'CustomerFollowUps' AND column_name IN ('Method', 'ContactId', 'ContactName', 'TargetIds', 'TargetNames'))
                OR (table_name = 'CustomerContacts' AND column_name = 'Email')
                OR (table_name = 'SalesProjects' AND column_name IN ('IsSimplified', 'ExpectedDate', 'ContactId', 'ContactName'))
                OR (table_name = 'CustomerFollowUps' AND column_name = 'FollowUpType' AND is_nullable = 'YES')
                OR (table_name = 'SalesProjects' AND is_nullable = 'YES' AND column_name IN
                    ('ProjectType', 'ProjectStatus', 'ExpectedSigningDate')))
            """;
        Assert.Equal(0L, await command.ExecuteScalarAsync(TestContext.Current.CancellationToken));
        command.CommandText = """
            SELECT count(*) FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'SalesProjects' AND is_nullable = 'NO'
                AND data_type = 'ARRAY' AND column_name IN ('ContactIds', 'ContactNames', 'ChannelIds', 'ChannelNames')
            """;
        Assert.Equal(4L, await command.ExecuteScalarAsync(TestContext.Current.CancellationToken));
        command.CommandText = """
            SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'SalesProjects'
                AND column_name IN ('IsImportant', 'IsLowRisk') AND data_type = 'boolean'
                AND is_nullable = 'NO' AND column_default = 'false'
            """;
        Assert.Equal(2L, await command.ExecuteScalarAsync(TestContext.Current.CancellationToken));
        command.CommandText = """
            SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'CustomerFollowUps'
                AND column_name IN ('ContactIds', 'ContactNames', 'ChannelIds', 'ChannelNames', 'ChannelContactIds', 'ChannelContactNames')
                AND data_type = 'ARRAY' AND is_nullable = 'NO' AND column_default IS NOT NULL
            """;
        Assert.Equal(6L, await command.ExecuteScalarAsync(TestContext.Current.CancellationToken));
        var settings = await context.SalesApprovalConfigurations.SingleAsync(TestContext.Current.CancellationToken);
        using var json = JsonDocument.Parse(settings.Content);
        Assert.Equal(JsonValueKind.Array, json.RootElement.GetProperty("routes").ValueKind);
        Assert.Equal(JsonValueKind.Array, json.RootElement.GetProperty("assignments").ValueKind);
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
