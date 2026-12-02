using System.Diagnostics.CodeAnalysis;
using MemoryPack;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.Caching.Memory;

namespace YIIXCRM.Services.Cache;

public class CacheHelper(
    IDistributedCache distributedCache,
    IMemoryCache memoryCache)
{
    /// <summary>
    /// Get or create cache, if cache not exists will block.
    /// Use local memory cache first to reduce the pressure on distributed cache.
    /// </summary>
    public async Task<TResult> GetOrCreateAsync<TResult, TLogger>(
        ILogger<TLogger> logger,
        string key,
        Func<DistributedCacheEntryOptions, Task<TResult>> func,
        MemoryCacheEntryOptions? memoryCacheOptions = null,
        CancellationToken token = default)
    {
        var value = await memoryCache.GetOrCreateAsync<TResult>(key,
            _ => GetOrCreateFromDistributedCacheAsync(logger, key, func, token),
            memoryCacheOptions ?? CommonMemoryCacheOptions);

        return value ?? await GetOrCreateFromDistributedCacheAsync(logger, key, func, token);
    }

    /// <summary>
    /// Get cache value, return null if not exists.
    /// </summary>
    public async Task<TResult?> GetAsync<TResult>(string key, CancellationToken token = default)
    {
        if (memoryCache.TryGetValue(key, out TResult? value) && value is not null)
            return value;

        var bytes = await distributedCache.GetAsync(key, token);
        if (TryDeserialize(bytes, ref value))
            memoryCache.Set(key, value, CommonMemoryCacheOptions);

        return value;
    }

    public Task<string?> GetStringAsync(string key, CancellationToken token = default)
    {
        if (memoryCache.TryGetValue(key, out string? value) && value is not null)
            return Task.FromResult<string?>(value);

        return distributedCache.GetStringAsync(key, token);
    }

    public async Task SetStringAsync(string key, string value, DistributedCacheEntryOptions options,
        CancellationToken token = default)
    {
        await distributedCache.SetStringAsync(key, value, options, token);
        memoryCache.Set(key, value, CommonMemoryCacheOptions);
    }

    public async Task RemoveAsync(string key, CancellationToken token)
    {
        await distributedCache.RemoveAsync(key, token);
        memoryCache.Remove(key);
    }

    private static readonly MemoryCacheEntryOptions CommonMemoryCacheOptions = new()
    {
        AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(5),
    };

    private async Task<TResult> GetOrCreateFromDistributedCacheAsync<TResult, TLogger>(
        ILogger<TLogger> logger,
        string key,
        Func<DistributedCacheEntryOptions, Task<TResult>> func,
        CancellationToken token = default)
    {
        var cacheTime = DateTimeOffset.Now;
        var value = await distributedCache.GetAsync(key, token);
        TResult? result = default;

        // most of the time, the cache is already been set
        if (TryDeserialize(value, ref result))
            return result;

        // wait if the cache is updating
        value = await WaitLockAsync(key, token);

        if (TryDeserialize(value, ref result))
            return result;

        var lockKey = CacheKey.UpdateLock(key);
        await SetLockAsync(lockKey, token);

        int byteCount;
        try
        {
            // begin the update
            var cacheOptions = new DistributedCacheEntryOptions();
            result = await func(cacheOptions);
            var bytes = MemoryPackSerializer.Serialize(result);
            byteCount = bytes.Length;

            // finish the update
            await distributedCache.SetAsync(key, bytes, cacheOptions, token);
        }
        finally
        {
            // always release the lock
            await ReleaseLockAsync(lockKey, token);
        }

        logger.SystemLog(StaticLocalizer[
            nameof(Resources.Program.Cache_Updated),
            key, cacheTime.ToString("HH:mm:ss.fff"), byteCount
        ], TaskStatus.Success, LogLevel.Debug);

        return result;
    }

    private static bool TryDeserialize<TResult>(byte[]? value, [NotNullWhen(true)] ref TResult? result)
    {
        if (value is null)
            return false;

        try
        {
            if (MemoryPackSerializer.Deserialize<TResult>(value) is { } deserialized)
                result = deserialized;

            return result is not null;
        }
        catch
        {
            return false;
        }
    }

    private async Task<byte[]?> WaitLockAsync(string key, CancellationToken token = default)
    {
        var lockKey = CacheKey.UpdateLock(key);
        var lockValue = await distributedCache.GetAsync(lockKey, token);

        if (lockValue is null)
            return null;

        while (lockValue is not null)
        {
            await Task.Delay(100, token);
            lockValue = await distributedCache.GetAsync(lockKey, token);
        }

        // if we wait for the lock, we should try to get the value again
        return await distributedCache.GetAsync(key, token);
    }

    private Task SetLockAsync(string lockKey, CancellationToken token = default)
        => distributedCache.SetAsync(lockKey, [],
            new DistributedCacheEntryOptions { SlidingExpiration = TimeSpan.FromMinutes(1) }, token);

    private Task ReleaseLockAsync(string lockKey, CancellationToken token = default) =>
        distributedCache.RemoveAsync(lockKey, token);
}

/// <summary>
/// Cache keys
/// </summary>
public static class CacheKey
{
    /// <summary>
    /// Favicon
    /// </summary>
    public const string Favicon = "_Favicon";

    /// <summary>
    /// Index
    /// </summary>
    public const string Index = "_Index";

    /// <summary>
    /// Posts
    /// </summary>
    public const string Posts = "_Posts";

    /// <summary>
    /// The client configuration
    /// </summary>
    public const string ClientConfig = "_ClientConfig";

    /// <summary>
    /// The captcha configuration
    /// </summary>
    public const string CaptchaConfig = "_CaptchaConfig";

    /// <summary>
    /// The cache update lock
    /// </summary>
    public static string UpdateLock(string key) => $"_UpdateLock{key}";

    /// <summary>
    /// HashPow cache
    /// </summary>
    public static string HashPow(string key) => $"_HP_{key}";
}
