using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using YIIXCRM.Integration.Test.Base;
using YIIXCRM.Models;
using YIIXCRM.Models.Data;
using YIIXCRM.Models.Internal;
using YIIXCRM.Models.Request.Account;
using YIIXCRM.Models.Request.Admin;
using YIIXCRM.Services.Cache;
using YIIXCRM.Services.Config;
using YIIXCRM.Utils;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace YIIXCRM.Integration.Test.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public class AdminConfigurationTests(YIIXCRMApplicationFactory factory, ITestOutputHelper output)
{
    private async Task RestoreDefaults()
    {
        using var scope = factory.Services.CreateScope();
        var config = scope.ServiceProvider.GetRequiredService<IConfigService>();
        await config.SaveConfig(new GlobalConfig(), TestContext.Current.CancellationToken);
        await config.SaveConfig(new AccountPolicy(), TestContext.Current.CancellationToken);

        var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var values = await context.Configs.Where(item =>
                item.ConfigKey == "GlobalConfig:Title" || item.ConfigKey == "GlobalConfig:Slogan" ||
                item.ConfigKey == "GlobalConfig:ApiEncryption")
            .ToArrayAsync(TestContext.Current.CancellationToken);
        output.WriteLine($"Restored config: {string.Join(';', values.Select(item => $"{item.ConfigKey}={item.Value}"))}");

        var cacheHelper = scope.ServiceProvider.GetRequiredService<CacheHelper>();
        await cacheHelper.RemoveAsync(CacheKey.ClientConfig, TestContext.Current.CancellationToken);
    }

    [Fact]
    public async Task UpdateConfigs_PersistsAndRefreshesClientConfig()
    {
        await RestoreDefaults();
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        try
        {
            var response = await client.PutAsJsonAsync("/api/Admin/Config", new ConfigEditModel
            {
                GlobalConfig = new GlobalConfig { Title = "YIIXCRM-TEST", Slogan = "测试标语" },
                AccountPolicy = new AccountPolicy { AllowRegister = false, EmailDomainList = "example.local" }
            }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);

            var configs = await client.GetFromJsonAsync<ConfigEditModel>("/api/Admin/Config",
                IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            output.WriteLine($"Updated config: {configs!.GlobalConfig!.Title}, AllowRegister={configs.AccountPolicy!.AllowRegister}");
            Assert.Equal("YIIXCRM-TEST", configs.GlobalConfig.Title);
            Assert.False(configs.AccountPolicy!.AllowRegister);
            Assert.Equal("example.local", configs.AccountPolicy.EmailDomainList);

            var clientConfig = await client.GetStringAsync("/api/Config", TestContext.Current.CancellationToken);
            using var json = JsonDocument.Parse(clientConfig);
            Assert.Equal("YIIXCRM-TEST", json.RootElement.GetProperty("title").GetString());
            Assert.Equal("测试标语", json.RootElement.GetProperty("slogan").GetString());

            using var registerClient = factory.CreateClient();
            var register = await registerClient.PostAsJsonAsync("/api/Account/Register", new RegisterModel
            {
                UserName = TestDataSeeder.RandomName(), Email = $"{TestDataSeeder.RandomName()}@example.local",
                Password = "P@ssw0rd!123"
            }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.BadRequest, register.StatusCode);
        }
        finally
        {
            await RestoreDefaults();
        }
    }

    [Fact]
    public async Task ApiEncryption_CanBeEnabledAndGeneratesPublicKey()
    {
        await RestoreDefaults();
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        try
        {
            var response = await client.PutAsJsonAsync("/api/Admin/Config", new ConfigEditModel
            {
                GlobalConfig = new GlobalConfig { ApiEncryption = true }
            }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);

            var config = await client.GetStringAsync("/api/Config", TestContext.Current.CancellationToken);
            using var json = JsonDocument.Parse(config);
            output.WriteLine($"Encryption config: {config}");
            Assert.False(string.IsNullOrWhiteSpace(json.RootElement.GetProperty("apiPublicKey").GetString()));
        }
        finally
        {
            await RestoreDefaults();
        }
    }

    [Fact]
    public async Task Logo_CanBeUploadedReadAndReset()
    {
        await RestoreDefaults();
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var upload = TestFiles.CreatePngUpload(formName: "file");
        var response = await client.PostAsync("/api/Admin/Config/Logo", upload,
            TestContext.Current.CancellationToken);
        output.WriteLine($"Logo response: {response.StatusCode}, {await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken)}");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var configs = await client.GetFromJsonAsync<ConfigEditModel>("/api/Admin/Config",
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        var hash = configs!.GlobalConfig!.LogoHash;
        Assert.False(string.IsNullOrWhiteSpace(hash));
        Assert.False(string.IsNullOrWhiteSpace(configs.GlobalConfig.FaviconHash));

        var asset = await client.GetAsync($"/assets/{hash}/logo", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, asset.StatusCode);

        var files = await client.GetFromJsonAsync<TestArrayResponse<LocalFile>>("/api/Admin/Files?count=500",
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Contains(files!.Data, file => file.Hash == hash);

        var reset = await client.DeleteAsync("/api/Admin/Config/Logo", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, reset.StatusCode);
        configs = await client.GetFromJsonAsync<ConfigEditModel>("/api/Admin/Config",
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.True(string.IsNullOrEmpty(configs!.GlobalConfig!.LogoHash));
        Assert.True(string.IsNullOrEmpty(configs.GlobalConfig.FaviconHash));
    }

    [Fact]
    public async Task Logo_RejectsEmptyAndOversizedFiles()
    {
        await RestoreDefaults();
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var empty = TestFiles.CreateUpload([], "empty.png", "image/png");
        var emptyResponse = await client.PostAsync("/api/Admin/Config/Logo", empty,
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, emptyResponse.StatusCode);

        using var large = TestFiles.CreateUpload(new byte[3 * 1024 * 1024 + 1], "large.png", "image/png");
        var largeResponse = await client.PostAsync("/api/Admin/Config/Logo", large,
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, largeResponse.StatusCode);
    }

    [Fact]
    public async Task Logs_AndFiles_SupportPagination()
    {
        await RestoreDefaults();
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var upload = TestFiles.CreateUpload("pagination-test"u8.ToArray(), "pagination.txt", "text/plain");
        var uploadResponse = await client.PostAsync("/api/Assets", upload, TestContext.Current.CancellationToken);
        uploadResponse.EnsureSuccessStatusCode();

        var files = await client.GetFromJsonAsync<TestArrayResponse<LocalFile>>("/api/Admin/Files?count=1&skip=0",
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(1, files!.Length);

        var logs = await client.GetFromJsonAsync<LogMessageModel[]>("/api/Admin/Logs?level=All&count=1000",
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.NotEmpty(logs!);

        var firstLog = await client.GetFromJsonAsync<LogMessageModel[]>("/api/Admin/Logs?level=All&count=1&skip=0",
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Single(firstLog!);
    }
}
