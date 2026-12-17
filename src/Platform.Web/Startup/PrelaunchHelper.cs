using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Caching.Distributed;
using Platform.Web.Features.Account.Models;
using Platform.Web.Infrastructure.Cache;
using Platform.Web.Infrastructure.Database.Initialization;
using Platform.Web.Infrastructure.Logging;

namespace Platform.Web.Startup;

public static class PrelaunchHelper
{
    extension(WebApplication app)
    {
        public async Task RunPrelaunchWorkAsync()
        {
            using var serviceScope = app.Services.GetRequiredService<IServiceScopeFactory>().CreateScope();

            var logger = serviceScope.ServiceProvider.GetRequiredService<ILogger<Program>>();
            var context = serviceScope.ServiceProvider.GetRequiredService<AppDbContext>();
            var cache = serviceScope.ServiceProvider.GetRequiredService<IDistributedCache>();

            if (app.Configuration["xorKey"] is not { Length: > 0 })
                ExitWithFatalMessage(StaticLocalizer[nameof(Resources.Program.Init_XorKeyNotSet)]);

            await DatabaseInitializer.EnsureAsync(context);

            var userManager = serviceScope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
            var password = app.Environment.IsDevelopment()
                ? "Admin@2022"
                : app.Configuration.GetValue<string>("ADMIN_PASSWORD");
            await AdministratorInitializer.EnsureAsync(userManager, password);

            if (!cache.CacheCheck(logger))
                ExitWithFatalMessage(StaticLocalizer[nameof(Resources.Program.Init_InvalidCacheConfig)]);

            await cache.RemoveAsync(CacheKey.Index);
            await cache.RemoveAsync(CacheKey.ClientConfig);
            await cache.RemoveAsync(CacheKey.CaptchaConfig);
        }
    }

    extension(IDistributedCache cache)
    {
        private bool CacheCheck(ILogger<Program> logger)
        {
            var version = typeof(Program).Assembly.GetName().Version?.ToString() ?? "unknown";
            var cacheVersion = $"Platform@{version}";

            try
            {
                cache.SetString("_ValidCheck", cacheVersion);
                return cache.GetString("_ValidCheck") == cacheVersion;
            }
            catch (Exception e)
            {
                logger.LogErrorMessage(e, StaticLocalizer[nameof(Resources.Program.Init_InvalidCacheConfig)]);
                return false;
            }
        }
    }
}
