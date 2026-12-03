using Platform.Web.Models.Internal;
using Platform.Web.Services.Cache;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Distributed;

namespace Platform.Web.Utils;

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
            // EnsureCreated does not add tables to an already initialized installation.
            await context.Database.ExecuteSqlRawAsync("""
                CREATE TABLE IF NOT EXISTS "DepartmentRoleGrants" (
                    "DepartmentId" uuid NOT NULL REFERENCES "Departments" ("Id") ON DELETE CASCADE,
                    "RoleId" uuid NOT NULL REFERENCES "AspNetRoles" ("Id") ON DELETE CASCADE,
                    PRIMARY KEY ("DepartmentId", "RoleId")
                );
                CREATE INDEX IF NOT EXISTS "IX_DepartmentRoleGrants_RoleId" ON "DepartmentRoleGrants" ("RoleId");
                """);
            await EnsureHeadquartersAsync(context);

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

            var userManager = serviceScope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
            var password = app.Environment.IsDevelopment()
                ? "Admin@2022"
                : app.Configuration.GetValue<string>("ADMIN_PASSWORD");
            await EnsureBuiltInAdministratorAsync(userManager, password);

            if (!cache.CacheCheck(logger))
                ExitWithFatalMessage(StaticLocalizer[nameof(Resources.Program.Init_InvalidCacheConfig)]);

            await cache.RemoveAsync(CacheKey.Index);
            await cache.RemoveAsync(CacheKey.ClientConfig);
            await cache.RemoveAsync(CacheKey.CaptchaConfig);
        }
    }

    private static async Task EnsureBuiltInAdministratorAsync(UserManager<UserInfo> userManager, string? password)
    {
        var admin = await userManager.FindByNameAsync(UserInfo.BuiltInAdministratorName);
        var legacy = await userManager.FindByNameAsync("admin");
        if (admin is not null && (admin.Role != Role.Admin || legacy?.Role == Role.Admin))
            throw new InvalidOperationException("The reserved built-in administrator username is already in use.");

        admin ??= legacy?.Role == Role.Admin ? legacy : null;
        IdentityResult result;
        if (admin is not null)
        {
            if (admin.UserName == UserInfo.BuiltInAdministratorName &&
                admin.RealName == UserInfo.BuiltInAdministratorRealName && admin.AvatarHash is null)
                return;

            admin.RealName = UserInfo.BuiltInAdministratorRealName;
            admin.AvatarHash = null;
            // Rename the old account in place, preserving its ID, password and relationships.
            result = admin.UserName == UserInfo.BuiltInAdministratorName
                ? await userManager.UpdateAsync(admin)
                : await userManager.SetUserNameAsync(admin, UserInfo.BuiltInAdministratorName);
        }
        else
        {
            if (password is null) return;
            result = await userManager.CreateAsync(new UserInfo
            {
                UserName = UserInfo.BuiltInAdministratorName,
                RealName = UserInfo.BuiltInAdministratorRealName,
                Email = "xiaoshae@example.invalid",
                Role = Role.Admin,
                EmailConfirmed = true,
                RegisterTimeUtc = DateTimeOffset.UtcNow
            }, password);
        }

        if (!result.Succeeded)
            throw new InvalidOperationException(StaticLocalizer[nameof(Resources.Program.Init_AdminCreationFailed),
                string.Join("; ", result.Errors.Select(error => error.Description))]);
    }

    private static async Task EnsureHeadquartersAsync(AppDbContext context)
    {
        var rootId = Department.HeadquartersId;
        // The fixed key makes concurrent startup inserts safe and preserves a custom name.
        if (!await context.Departments.AnyAsync(d => d.Id == rootId))
        {
            var now = DateTimeOffset.UtcNow;
            await context.Database.ExecuteSqlAsync($"""
                INSERT INTO "Departments" ("Id", "Name", "SortOrder", "CreatedAtUtc", "UpdatedAtUtc")
                VALUES ({rootId}, {Department.DefaultHeadquartersName}, 0, {now}, {now})
                ON CONFLICT ("Id") DO NOTHING
                """);
        }

        // Preserve existing department IDs and memberships when upgrading an initialized database.
        var updatedAt = DateTimeOffset.UtcNow;
        await context.Departments.Where(d => d.Id != rootId && d.ParentId == null)
            .ExecuteUpdateAsync(d => d.SetProperty(item => item.ParentId, rootId)
                .SetProperty(item => item.UpdatedAtUtc, updatedAt));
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
