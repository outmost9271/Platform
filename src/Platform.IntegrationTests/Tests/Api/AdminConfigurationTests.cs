using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Admin.Models;
using Platform.Web.Infrastructure.Cache;
using Platform.Web.Infrastructure.Configuration;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Infrastructure.Storage;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public class AdminConfigurationTests(WebApplicationTestFactory factory, ITestOutputHelper output)
{
    private async Task RestoreDefaults() => await TestConfiguration.ResetAsync(factory);

    [Fact]
    public async Task UpdateConfigs_PersistsAndRefreshesClientConfig()
    {
        await RestoreDefaults();
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        try
        {
            var response = await client.PutAsJsonAsync("/api/Admin/Config", new ConfigEditModel
            {
                GlobalConfig = new GlobalConfig { Title = "Platform-TEST" },
                AccountPolicy = new AccountPolicy { AllowRegister = false, EmailDomainList = "example.local" }
            }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);

            var configs = await client.GetFromJsonAsync<ConfigEditModel>("/api/Admin/Config",
                IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            output.WriteLine($"Updated config: {configs!.GlobalConfig!.Title}, AllowRegister={configs.AccountPolicy!.AllowRegister}");
            Assert.Equal("Platform-TEST", configs.GlobalConfig.Title);
            Assert.False(configs.AccountPolicy!.AllowRegister);
            Assert.Equal("example.local", configs.AccountPolicy.EmailDomainList);

            var clientConfig = await client.GetStringAsync("/api/Config", TestContext.Current.CancellationToken);
            using var json = JsonDocument.Parse(clientConfig);
            Assert.Equal("Platform-TEST", json.RootElement.GetProperty("title").GetString());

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

        using var anonymous = factory.CreateClient();
        var logoUrl = $"/assets/{hash}/logo";
        using var asset = await anonymous.GetAsync(logoUrl, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, asset.StatusCode);
        Assert.True(asset.Headers.CacheControl?.NoStore);
        using var alias = await anonymous.GetAsync($"/assets/{hash}/avatar", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, alias.StatusCode);

        var files = await client.GetFromJsonAsync<TestArrayResponse<LocalFile>>("/api/Admin/Files?count=500",
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Contains(files!.Data, file => file.Hash == hash);

        var reset = await client.DeleteAsync("/api/Admin/Config/Logo", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, reset.StatusCode);
        using var previous = await anonymous.GetAsync(logoUrl, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, previous.StatusCode);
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
