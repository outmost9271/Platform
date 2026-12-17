using System.Net;
using System.Net.Http.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Models.Data;
using Platform.Web.Storage.Interface;
using Platform.Web.Shared;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public class AssetManagementTests(WebApplicationTestFactory factory)
{
    [Fact]
    public async Task DuplicateBlobs_DecrementReferenceBeforePhysicalDeletion()
    {
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var hash = string.Empty;
        for (var i = 0; i < 2; i++)
        {
            using var upload = TestFiles.CreateUpload("duplicate-content"u8.ToArray(), "duplicate.txt", "text/plain");
            var response = await client.PostAsync("/api/Assets", upload, TestContext.Current.CancellationToken);
            response.EnsureSuccessStatusCode();
            var files = await response.Content.ReadFromJsonAsync<List<LocalFile>>(IntegrationTestClient.JsonOptions,
                TestContext.Current.CancellationToken);
            hash = Assert.Single(files!).Hash;
        }

        using (var scope = factory.Services.CreateScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var file = await context.Files.SingleAsync(file => file.Hash == hash,
                TestContext.Current.CancellationToken);
            Assert.Equal(2u, file.ReferenceCount);
        }

        var firstDelete = await client.DeleteAsync($"/api/Assets/{hash}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, firstDelete.StatusCode);
        using (var scope = factory.Services.CreateScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var file = await context.Files.SingleAsync(file => file.Hash == hash,
                TestContext.Current.CancellationToken);
            Assert.Equal(1u, file.ReferenceCount);
        }
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"/assets/{hash}/duplicate.txt",
            TestContext.Current.CancellationToken)).StatusCode);

        var secondDelete = await client.DeleteAsync($"/api/Assets/{hash}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, secondDelete.StatusCode);
        using (var scope = factory.Services.CreateScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await context.Files.AnyAsync(file => file.Hash == hash,
                TestContext.Current.CancellationToken));
        }
        using (var scope = factory.Services.CreateScope())
        {
            var storage = scope.ServiceProvider.GetRequiredService<IBlobStorage>();
            var path = StoragePath.Combine("uploads", hash[..2], hash[2..4], hash);
            Assert.False(await storage.ExistsAsync(path, TestContext.Current.CancellationToken));
        }
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/assets/{hash}/deleted-check.txt",
            TestContext.Current.CancellationToken)).StatusCode);
    }

    [Fact]
    public async Task UploadMultipleFiles_IgnoresEmptyFilesAndChecksPermissions()
    {
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var content = new MultipartFormDataContent();
        content.Add(new ByteArrayContent([]), "files", "empty.txt");
        content.Add(new ByteArrayContent("valid"u8.ToArray()), "files", "valid.txt");
        var response = await client.PostAsync("/api/Assets", content, TestContext.Current.CancellationToken);
        var files = await response.Content.ReadFromJsonAsync<List<LocalFile>>(IntegrationTestClient.JsonOptions,
            TestContext.Current.CancellationToken);
        Assert.Equal("valid.txt", Assert.Single(files!).Name);

        using var anonymous = factory.CreateClient();
        using var anonymousUpload = TestFiles.CreateUpload("anonymous"u8.ToArray(), "anonymous.txt", "text/plain");
        var anonymousResponse = await anonymous.PostAsync("/api/Assets", anonymousUpload,
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        var (userClient, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var userUpload = TestFiles.CreateUpload("user"u8.ToArray(), "user.txt", "text/plain");
        var userResponse = await userClient.PostAsync("/api/Assets", userUpload,
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Forbidden, userResponse.StatusCode);
    }

    [Fact]
    public async Task MissingFiles_ReturnNotFound()
    {
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var hash = new string('0', 64);

        var response = await client.GetAsync($"/assets/{hash}/missing.txt", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);

        var delete = await client.DeleteAsync($"/api/Assets/{hash}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, delete.StatusCode);
    }

    [Fact]
    public async Task BlobStorage_SupportsTextMetadataListingStreamsAndDeletion()
    {
        using var scope = factory.Services.CreateScope();
        var storage = scope.ServiceProvider.GetRequiredService<IBlobStorage>();
        var path = $"test/{Guid.NewGuid():N}/item.txt";
        const string text = "storage integration content";

        await storage.WriteTextAsync(path, text, TestContext.Current.CancellationToken);
        Assert.True(await storage.ExistsAsync(path, TestContext.Current.CancellationToken));
        Assert.Equal(text, await storage.ReadTextAsync(path, TestContext.Current.CancellationToken));

        var metadata = await storage.GetBlobAsync(path, TestContext.Current.CancellationToken);
        Assert.False(metadata.IsDirectory);
        Assert.Equal(text.Length, metadata.Size);

        var parent = path[..path.LastIndexOf('/')];
        var items = await storage.ListAsync(parent, cancellationToken: TestContext.Current.CancellationToken);
        Assert.Contains(items, item => item.Name == "item.txt");
        Assert.True(await storage.CountAsync(parent, TestContext.Current.CancellationToken) > 0);

        await using var stream = await storage.OpenReadAsync(path, TestContext.Current.CancellationToken);
        using var reader = new StreamReader(stream);
        Assert.Equal(text, await reader.ReadToEndAsync(TestContext.Current.CancellationToken));

        await storage.DeleteAsync(path, TestContext.Current.CancellationToken);
        Assert.False(await storage.ExistsAsync(path, TestContext.Current.CancellationToken));
    }
}
