using Platform.Web.Models.Internal;
using Platform.Web.Infrastructure.Cache;
using Platform.Web.Services.Config;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Platform.IntegrationTests.Base;

public static class TestConfiguration
{
    public static async Task ResetAsync(WebApplicationTestFactory factory)
    {
        using var scope = factory.Services.CreateScope();
        var config = scope.ServiceProvider.GetRequiredService<IConfigService>();
        await config.SaveConfig(new GlobalConfig(), TestContext.Current.CancellationToken);
        await config.SaveConfig(new AccountPolicy(), TestContext.Current.CancellationToken);

        var cacheHelper = scope.ServiceProvider.GetRequiredService<CacheHelper>();
        await cacheHelper.RemoveAsync(CacheKey.ClientConfig, TestContext.Current.CancellationToken);
        await cacheHelper.RemoveAsync(CacheKey.CaptchaConfig, TestContext.Current.CancellationToken);
    }

    public static async Task SaveAccountPolicyAsync(WebApplicationTestFactory factory, AccountPolicy policy)
    {
        using var scope = factory.Services.CreateScope();
        var config = scope.ServiceProvider.GetRequiredService<IConfigService>();
        await config.SaveConfig(policy, TestContext.Current.CancellationToken);

        var cacheHelper = scope.ServiceProvider.GetRequiredService<CacheHelper>();
        await cacheHelper.RemoveAsync(CacheKey.ClientConfig, TestContext.Current.CancellationToken);
        await cacheHelper.RemoveAsync(CacheKey.CaptchaConfig, TestContext.Current.CancellationToken);
    }
}
