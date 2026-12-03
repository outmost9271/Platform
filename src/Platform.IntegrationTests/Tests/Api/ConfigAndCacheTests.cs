using System.Text;
using Platform.IntegrationTests.Base;
using Platform.Web.Models.Internal;
using Platform.Web.Services.Cache;
using Platform.Web.Services.Config;
using Platform.Web.Utils;
using DotNet.Testcontainers.Builders;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Caching.StackExchangeRedis;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Org.BouncyCastle.Crypto.Parameters;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public class ConfigAndCacheTests(WebApplicationTestFactory factory)
{
    [Fact]
    public async Task CacheHelper_CachesReadsAndRemovesValues()
    {
        using var scope = factory.Services.CreateScope();
        var cache = scope.ServiceProvider.GetRequiredService<CacheHelper>();
        var key = $"test-{Guid.NewGuid():N}";
        var calls = 0;

        async Task<DataWithModifiedTime<string>> Factory(DistributedCacheEntryOptions _)
        {
            calls++;
            return new DataWithModifiedTime<string>("cached-value", DateTimeOffset.UtcNow);
        }

        var first = await cache.GetOrCreateAsync(NullLogger<CacheHelper>.Instance, key, Factory,
            token: TestContext.Current.CancellationToken);
        var second = await cache.GetOrCreateAsync(NullLogger<CacheHelper>.Instance, key, Factory,
            token: TestContext.Current.CancellationToken);

        Assert.Equal("cached-value", first.Data);
        Assert.Equal("cached-value", second.Data);
        Assert.Equal(1, calls);

        var cached = await cache.GetAsync<DataWithModifiedTime<string>>(key, TestContext.Current.CancellationToken);
        Assert.Equal("cached-value", cached!.Data);

        await cache.RemoveAsync(key, TestContext.Current.CancellationToken);
        Assert.Null(await cache.GetAsync<DataWithModifiedTime<string>>(key, TestContext.Current.CancellationToken));

        await cache.GetOrCreateAsync(NullLogger<CacheHelper>.Instance, key, Factory,
            token: TestContext.Current.CancellationToken);
        Assert.Equal(2, calls);
    }

    [Fact]
    public async Task CacheHelper_WaitsForUpdateLockAndReleasesIt()
    {
        using var scope = factory.Services.CreateScope();
        var cache = scope.ServiceProvider.GetRequiredService<CacheHelper>();
        var distributed = scope.ServiceProvider.GetRequiredService<IDistributedCache>();
        var key = $"test-lock-{Guid.NewGuid():N}";
        await distributed.SetAsync(CacheKey.UpdateLock(key), [], TestContext.Current.CancellationToken);

        var task = cache.GetOrCreateAsync(NullLogger<CacheHelper>.Instance, key,
            async _ =>
            {
                await Task.Delay(100, TestContext.Current.CancellationToken);
                return new DataWithModifiedTime<string>("released", DateTimeOffset.UtcNow);
            }, token: TestContext.Current.CancellationToken);

        await Task.Delay(100, TestContext.Current.CancellationToken);
        await distributed.RemoveAsync(CacheKey.UpdateLock(key), TestContext.Current.CancellationToken);
        var result = await task.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);

        Assert.Equal("released", result.Data);
        Assert.Null(await distributed.GetAsync(CacheKey.UpdateLock(key), TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task CacheHelper_ReleasesRedisUpdateLockWhenRequestIsCanceled()
    {
        var testToken = TestContext.Current.CancellationToken;
        await using var redis = new ContainerBuilder("redis:7-alpine")
            .WithPortBinding(6379, true)
            .WithWaitStrategy(Wait.ForUnixContainer().UntilCommandIsCompleted("redis-cli", "ping"))
            .Build();
        await redis.StartAsync(testToken);

        using var distributed = new RedisCache(Options.Create(new RedisCacheOptions
        {
            Configuration = $"{redis.Hostname}:{redis.GetMappedPublicPort(6379)}"
        }));
        using var memory = new MemoryCache(Options.Create(new MemoryCacheOptions()));
        var cache = new CacheHelper(distributed, memory);
        const string key = "test-canceled-lock";
        using var request = CancellationTokenSource.CreateLinkedTokenSource(testToken);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => cache.GetOrCreateAsync<string, CacheHelper>(
            NullLogger<CacheHelper>.Instance, key, async _ =>
            {
                Assert.NotNull(await distributed.GetAsync(CacheKey.UpdateLock(key), testToken));
                await request.CancelAsync();
                request.Token.ThrowIfCancellationRequested();
                return "not cached";
            }, token: request.Token));

        Assert.Null(await distributed.GetAsync(CacheKey.UpdateLock(key), testToken));
        var result = await cache.GetOrCreateAsync(NullLogger<CacheHelper>.Instance, key,
            _ => Task.FromResult("recovered"), token: testToken);
        Assert.Equal("recovered", result);
    }

    [Fact]
    public async Task ConfigService_EncryptsDecryptsAndSignsData()
    {
        try
        {
            using var scope = factory.Services.CreateScope();
            var config = scope.ServiceProvider.GetRequiredService<IConfigService>();
            await config.UpdateApiEncryptionKey(TestContext.Current.CancellationToken);
            await config.SaveConfig(new GlobalConfig { ApiEncryption = true },
                TestContext.Current.CancellationToken);

            var managed = scope.ServiceProvider.GetRequiredService<IOptionsSnapshot<ManagedConfig>>().Value;
            var publicKey = new X25519PublicKeyParameters(Convert.FromBase64String(managed.ApiEncryption.PublicKey));
            var encrypted = CryptoUtils.EncryptData("secret-data"u8.ToArray(), publicKey);
            var decrypted = config.DecryptApiData(Convert.ToBase64String(encrypted));
            Assert.Equal("secret-data", decrypted);

            var tokenContext = await config.GetApiTokenContext(TestContext.Current.CancellationToken);
            var signature = tokenContext.Sign("signed-payload");
            Assert.True(tokenContext.Verify("signed-payload", signature));
            Assert.False(tokenContext.Verify("tampered-payload", signature));

            Assert.Equal("integration-test-xor-key", Encoding.UTF8.GetString(config.GetXorKey()));
            config.ReloadConfig();
        }
        finally
        {
            await TestConfiguration.ResetAsync(factory);
        }
    }
}
