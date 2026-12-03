using System.Security.Claims;
using Platform.IntegrationTests.Base;
using Platform.Web.Models;
using Platform.Web.Models.Data;
using Platform.Web.Services.HealthCheck;
using Platform.Web.Storage.Interface;
using Platform.Web.Utils;
using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Xunit;

namespace Platform.IntegrationTests.Tests.Database;

[Collection(nameof(IntegrationTestCollection))]
public class EntityRelationshipTests(WebApplicationTestFactory factory)
{
    [Fact]
    public async Task PostAuthorDeletion_SetsNullAndPreservesTagsAndTimestamp()
    {
        var user = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "P@ssw0rd!123", token: TestContext.Current.CancellationToken);
        var timestamp = new DateTimeOffset(2026, 1, 2, 3, 4, 5, TimeSpan.Zero).AddMilliseconds(123);
        string postId;
        using (var scope = factory.Services.CreateScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var post = new Post
            {
                Title = $"Relationship {Guid.NewGuid():N}"[..40],
                Summary = "Summary",
                Content = "Content",
                AuthorId = user.Id,
                Tags = ["crm", "customer"],
                UpdateTimeUtc = timestamp
            };
            await context.Posts.AddAsync(post, TestContext.Current.CancellationToken);
            await context.SaveChangesAsync(TestContext.Current.CancellationToken);
            postId = post.Id;
        }

        using (var scope = factory.Services.CreateScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var entity = await context.Users.SingleAsync(entity => entity.Id == user.Id,
                TestContext.Current.CancellationToken);
            context.Users.Remove(entity);
            await context.SaveChangesAsync(TestContext.Current.CancellationToken);
        }

        using var verifyScope = factory.Services.CreateScope();
        var verifyContext = verifyScope.ServiceProvider.GetRequiredService<AppDbContext>();
        var saved = await verifyContext.Posts.SingleAsync(post => post.Id == postId,
            TestContext.Current.CancellationToken);
        Assert.Null(saved.AuthorId);
        Assert.Equal(["crm", "customer"], saved.Tags);
        Assert.Equal(timestamp, saved.UpdateTimeUtc);
    }

    [Fact]
    public async Task ApiTokenCreatorDeletion_IsRestricted()
    {
        var user = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "P@ssw0rd!123", token: TestContext.Current.CancellationToken);
        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await context.ApiTokens.AddAsync(new ApiToken { Name = "Restrict test", CreatorId = user.Id },
            TestContext.Current.CancellationToken);
        await context.SaveChangesAsync(TestContext.Current.CancellationToken);

        var entity = await context.Users.SingleAsync(entity => entity.Id == user.Id,
            TestContext.Current.CancellationToken);
        context.Users.Remove(entity);
        await Assert.ThrowsAsync<DbUpdateException>(() => context.SaveChangesAsync(TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task DataProtectionKeys_CanBePersisted()
    {
        var name = $"key-{Guid.NewGuid():N}";
        using (var scope = factory.Services.CreateScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await context.DataProtectionKeys.AddAsync(new DataProtectionKey
            {
                FriendlyName = name,
                Xml = "<key>test</key>"
            }, TestContext.Current.CancellationToken);
            await context.SaveChangesAsync(TestContext.Current.CancellationToken);
        }

        using var verifyScope = factory.Services.CreateScope();
        var verifyContext = verifyScope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.True(await verifyContext.DataProtectionKeys.AnyAsync(key => key.FriendlyName == name,
            TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task HealthChecks_ReportHealthyAndStorageFailure()
    {
        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var databaseResult = await new DatabaseHealthCheck(context).CheckHealthAsync(new HealthCheckContext(),
            TestContext.Current.CancellationToken);
        Assert.Equal(HealthStatus.Healthy, databaseResult.Status);

        var distributed = scope.ServiceProvider.GetRequiredService<IDistributedCache>();
        var cacheResult = await new CacheHealthCheck(distributed).CheckHealthAsync(new HealthCheckContext(),
            TestContext.Current.CancellationToken);
        Assert.Equal(HealthStatus.Healthy, cacheResult.Status);

        var storage = scope.ServiceProvider.GetRequiredService<IBlobStorage>();
        var storageResult = await new StorageHealthCheck(storage).CheckHealthAsync(new HealthCheckContext(),
            TestContext.Current.CancellationToken);
        Assert.Equal(HealthStatus.Healthy, storageResult.Status);

        var failureResult = await new StorageHealthCheck(new FailingBlobStorage()).CheckHealthAsync(
            new HealthCheckContext(), TestContext.Current.CancellationToken);
        Assert.Equal(HealthStatus.Unhealthy, failureResult.Status);
    }

    [Fact]
    public async Task ContextHelper_ChecksRoleHierarchy()
    {
        var admin = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "P@ssw0rd!123", role: Role.Admin, token: TestContext.Current.CancellationToken);
        var monitor = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "P@ssw0rd!123", role: Role.Monitor, token: TestContext.Current.CancellationToken);
        var user = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "P@ssw0rd!123", role: Role.User, token: TestContext.Current.CancellationToken);
        using var scope = factory.Services.CreateScope();

        DefaultHttpContext Context(Guid id) => new()
        {
            RequestServices = scope.ServiceProvider,
            User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString())], "test"))
        };

        Assert.True(await ContextHelper.HasAdmin(Context(admin.Id)));
        Assert.True(await ContextHelper.HasMonitor(Context(admin.Id)));
        Assert.True(await ContextHelper.HasUser(Context(admin.Id)));

        Assert.False(await ContextHelper.HasAdmin(Context(monitor.Id)));
        Assert.True(await ContextHelper.HasMonitor(Context(monitor.Id)));
        Assert.True(await ContextHelper.HasUser(Context(monitor.Id)));

        Assert.False(await ContextHelper.HasAdmin(Context(user.Id)));
        Assert.False(await ContextHelper.HasMonitor(Context(user.Id)));
        Assert.True(await ContextHelper.HasUser(Context(user.Id)));
        Assert.False(await ContextHelper.HasUser(new DefaultHttpContext { RequestServices = scope.ServiceProvider }));
    }

    private sealed class FailingBlobStorage : IBlobStorage
    {
        public Task EnsureInitializedAsync(CancellationToken cancellationToken = default) => throw new InvalidOperationException();
        public Task<bool> ExistsAsync(string path, CancellationToken cancellationToken = default) => throw new InvalidOperationException();
        public Task DeleteAsync(string path, CancellationToken cancellationToken = default) => throw new InvalidOperationException();
        public Task<StorageItem> GetBlobAsync(string path, CancellationToken cancellationToken = default) => throw new InvalidOperationException();
        public Task<int> CountAsync(string path, CancellationToken cancellationToken = default) => throw new InvalidOperationException();
        public Task<Stream> OpenReadAsync(string path, CancellationToken cancellationToken = default) => throw new InvalidOperationException();
        public Task WriteAsync(string path, Stream content, bool append = false, CancellationToken cancellationToken = default) => throw new InvalidOperationException();
        public Task WriteFileAsync(string path, string localFilePath, CompressionFormat format = CompressionFormat.None, CancellationToken cancellationToken = default) => throw new InvalidOperationException();
        public Task WriteTextAsync(string path, string contents, CancellationToken cancellationToken = default) => throw new InvalidOperationException();
        public Task<string> ReadTextAsync(string path, CancellationToken cancellationToken = default) => throw new InvalidOperationException();
        public Task<IReadOnlyList<StorageItem>> ListAsync(string path, bool useFlatListing = false, CancellationToken cancellationToken = default) => throw new InvalidOperationException();
    }
}
