using YIIXCRM.Models.Internal;
using YIIXCRM.Services.Cache;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Distributed;

namespace YIIXCRM.Utils;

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

            if (context.Database.GetMigrations().Any())
                await context.Database.MigrateAsync();

            await context.Database.EnsureCreatedAsync();

            if (!await context.Posts.AnyAsync())
            {
                await context.Posts.AddAsync(new()
                {
                    UpdateTimeUtc = DateTimeOffset.UtcNow,
                    Title = StaticLocalizer[nameof(Resources.Program.Init_PostTitle)],
                    Summary = StaticLocalizer[nameof(Resources.Program.Init_PostSummary)],
                    Content = StaticLocalizer[nameof(Resources.Program.Init_PostContent)]
                });

                await context.SaveChangesAsync();
            }

            if (app.Environment.IsDevelopment() || app.Configuration.GetSection("ADMIN_PASSWORD").Exists())
            {
                var userManager =
                    serviceScope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
                var admin = await userManager.FindByNameAsync("admin");
                var password = app.Environment.IsDevelopment()
                    ? "Admin@2022"
                    : app.Configuration.GetValue<string>("ADMIN_PASSWORD");

                if (admin is null && password is not null)
                {
                    admin = new UserInfo
                    {
                        UserName = "admin",
                        Email = "admin@example.invalid",
                        Role = Role.Admin,
                        EmailConfirmed = true,
                        RegisterTimeUtc = DateTimeOffset.UtcNow
                    };

                    var result = await userManager.CreateAsync(admin, password);
                    if (!result.Succeeded)
                        logger.SystemLog(
                            StaticLocalizer[nameof(Resources.Program.Init_AdminCreationFailed),
                                result.Errors.FirstOrDefault()?.Description ?? "null"], TaskStatus.Failed,
                            LogLevel.Debug);
                }
            }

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
            var cacheVersion = $"YIIXCRM@{version}";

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
