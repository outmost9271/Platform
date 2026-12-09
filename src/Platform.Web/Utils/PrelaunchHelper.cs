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
            await context.Database.ExecuteSqlRawAsync("""
                SELECT pg_advisory_xact_lock(1789402232);
                CREATE TABLE IF NOT EXISTS "DailyReports" (
                    "UserId" uuid NOT NULL REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE,
                    "Date" date NOT NULL,
                    "TodayGoal" varchar(4000) NOT NULL,
                    "TomorrowGoal" varchar(4000) NOT NULL,
                    CONSTRAINT "PK_DailyReports" PRIMARY KEY ("UserId", "Date")
                );
                CREATE INDEX IF NOT EXISTS "IX_DailyReports_Date" ON "DailyReports" ("Date");
                CREATE TABLE IF NOT EXISTS "WeeklyReports" (
                    "UserId" uuid NOT NULL REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE,
                    "WeekStart" date NOT NULL,
                    "ThisWeekGoal" varchar(4000) NOT NULL,
                    "NextWeekGoal" varchar(4000) NOT NULL,
                    CONSTRAINT "PK_WeeklyReports" PRIMARY KEY ("UserId", "WeekStart"),
                    CONSTRAINT "CK_WeeklyReports_Monday" CHECK (EXTRACT(ISODOW FROM "WeekStart") = 1)
                );
                CREATE INDEX IF NOT EXISTS "IX_WeeklyReports_WeekStart" ON "WeeklyReports" ("WeekStart");
                ALTER TABLE "DailyReports" ADD COLUMN IF NOT EXISTS "SourceDate" date NULL;
                ALTER TABLE "WeeklyReports" ADD COLUMN IF NOT EXISTS "SourceDate" date NULL;
                DO $$ BEGIN
                    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CK_DailyReports_Source') THEN
                        ALTER TABLE "DailyReports" ADD CONSTRAINT "CK_DailyReports_Source" CHECK ("SourceDate" IS NULL OR "SourceDate" < "Date");
                    END IF;
                    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CK_WeeklyReports_Source') THEN
                        ALTER TABLE "WeeklyReports" ADD CONSTRAINT "CK_WeeklyReports_Source" CHECK ("SourceDate" IS NULL OR ("SourceDate" < "WeekStart" AND EXTRACT(ISODOW FROM "SourceDate") = 1));
                    END IF;
                END $$;
                DELETE FROM "Configs" WHERE "ConfigKey" = 'Reports:TrackingStart';
                """);
            await context.Database.ExecuteSqlRawAsync("""
                SELECT pg_advisory_xact_lock(1789402233);
                CREATE TABLE IF NOT EXISTS "Customers" (
                    "Id" uuid NOT NULL CONSTRAINT "PK_Customers" PRIMARY KEY,
                    "FullName" varchar(200) NOT NULL,
                    "RegistrationStatus" varchar(32) NOT NULL,
                    "CreatedAt" timestamp with time zone NOT NULL,
                    CONSTRAINT "CK_Customers_FullName" CHECK (length(btrim("FullName")) > 0),
                    CONSTRAINT "CK_Customers_RegistrationStatus" CHECK ("RegistrationStatus" IN
                        ('normal', 'cancelled', 'revoked', 'revoked_not_cancelled', 'abnormal', 'other_abnormal'))
                );
                CREATE UNIQUE INDEX IF NOT EXISTS "IX_Customers_FullName" ON "Customers" ("FullName");
                CREATE INDEX IF NOT EXISTS "IX_Customers_CreatedAt_Id" ON "Customers" ("CreatedAt", "Id");
                """);
            await context.Database.ExecuteSqlRawAsync("""
                SELECT pg_advisory_xact_lock(1789402234);
                CREATE TABLE IF NOT EXISTS "CustomerAliases" (
                    "CustomerId" uuid NOT NULL PRIMARY KEY REFERENCES "Customers" ("Id") ON DELETE CASCADE,
                    "Name" varchar(100) NOT NULL,
                    CONSTRAINT "CK_CustomerAliases_Name" CHECK (length(btrim("Name")) > 0)
                );
                DO $$ BEGIN
                    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                        AND table_name = 'Customers' AND column_name = 'ShortName') THEN
                        INSERT INTO "CustomerAliases" ("CustomerId", "Name")
                            SELECT "Id", btrim("ShortName") FROM "Customers" WHERE length(btrim("ShortName")) > 0
                            ON CONFLICT ("CustomerId") DO NOTHING;
                        ALTER TABLE "Customers" DROP COLUMN "ShortName";
                    END IF;
                END $$;
                CREATE TABLE IF NOT EXISTS "CustomerContacts" (
                    "Id" uuid NOT NULL PRIMARY KEY,
                    "CustomerId" uuid NOT NULL REFERENCES "Customers" ("Id") ON DELETE CASCADE,
                    "Name" varchar(100) NOT NULL,
                    "Position" varchar(100) NULL,
                    "Phones" text[] NOT NULL,
                    "Salutation" varchar(100) NULL,
                    "Notes" varchar(1000) NULL,
                    "CreatedAt" timestamp with time zone NOT NULL,
                    CONSTRAINT "CK_CustomerContacts_Name" CHECK (length(btrim("Name")) > 0)
                );
                CREATE INDEX IF NOT EXISTS "IX_CustomerContacts_CustomerId_CreatedAt_Id" ON "CustomerContacts" ("CustomerId", "CreatedAt", "Id");
                ALTER TABLE "CustomerContacts" ADD COLUMN IF NOT EXISTS "Phones" text[] NOT NULL DEFAULT ARRAY[]::text[];
                ALTER TABLE "CustomerContacts" ADD COLUMN IF NOT EXISTS "Salutation" varchar(100) NULL;
                DO $$ BEGIN
                    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                        AND table_name = 'CustomerContacts' AND column_name = 'Phone') THEN
                        UPDATE "CustomerContacts" SET "Phones" = ARRAY[btrim("Phone")]
                            WHERE "Phone" IS NOT NULL AND length(btrim("Phone")) > 0 AND cardinality("Phones") = 0;
                        ALTER TABLE "CustomerContacts" DROP COLUMN "Phone";
                    END IF;
                    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CK_CustomerContacts_Phones') THEN
                        -- Preserve legacy contacts without a phone, but require phones for every new or updated row.
                        ALTER TABLE "CustomerContacts" ADD CONSTRAINT "CK_CustomerContacts_Phones"
                            CHECK (cardinality("Phones") BETWEEN 1 AND 10 AND array_position("Phones", NULL) IS NULL) NOT VALID;
                    END IF;
                END $$;
                DROP INDEX IF EXISTS "IX_CustomerContacts_Primary";
                ALTER TABLE "CustomerContacts" DROP COLUMN IF EXISTS "IsPrimary";
                ALTER TABLE "CustomerContacts" DROP COLUMN IF EXISTS "Email";
                """);
            await ServiceTicketSchema.EnsureAsync(context);
            await SalesProjectSchema.EnsureAsync(context);
            await EnsureRoleGroupsAsync(context);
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

    private static async Task EnsureRoleGroupsAsync(AppDbContext context)
    {
        // Add the role hierarchy without changing existing roles or assignments.
        await context.Database.ExecuteSqlRawAsync("""
            SELECT pg_advisory_xact_lock(1789402231);
            CREATE TABLE IF NOT EXISTS "RoleGroups" (
                "Id" uuid PRIMARY KEY,
                "ParentId" uuid REFERENCES "RoleGroups" ("Id") ON DELETE RESTRICT,
                "Name" text NOT NULL,
                CONSTRAINT "CK_RoleGroups_Root" CHECK (("Id" = '00000000-0000-0000-0000-000000000002') = ("ParentId" IS NULL))
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_RoleGroups_ParentId_Name" ON "RoleGroups" ("ParentId", "Name");
            CREATE TABLE IF NOT EXISTS "UserRoleGroupGrants" (
                "UserId" uuid NOT NULL REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE,
                "GroupId" uuid NOT NULL REFERENCES "RoleGroups" ("Id") ON DELETE RESTRICT,
                PRIMARY KEY ("UserId", "GroupId")
            );
            CREATE INDEX IF NOT EXISTS "IX_UserRoleGroupGrants_GroupId" ON "UserRoleGroupGrants" ("GroupId");
            ALTER TABLE "AspNetRoles" ADD COLUMN IF NOT EXISTS "GroupId" uuid REFERENCES "RoleGroups" ("Id") ON DELETE RESTRICT;
            CREATE INDEX IF NOT EXISTS "IX_AspNetRoles_GroupId" ON "AspNetRoles" ("GroupId");
            INSERT INTO "RoleGroups" ("Id", "Name") VALUES ('00000000-0000-0000-0000-000000000002', '角色总组')
                ON CONFLICT ("Id") DO NOTHING;
            DO $upgrade$
            BEGIN
                IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                    AND table_name = 'AspNetRoles' AND column_name = 'GroupId' AND column_default IS NULL) THEN
                    -- On the old schema NULL meant the root, not an unassigned role.
                    UPDATE "AspNetRoles" SET "GroupId" = '00000000-0000-0000-0000-000000000002' WHERE "GroupId" IS NULL;
                    UPDATE "RoleGroups" SET "Name" = '角色总组'
                        WHERE "Id" = '00000000-0000-0000-0000-000000000002' AND "Name" = '全部角色';
                    ALTER TABLE "AspNetRoles" ALTER COLUMN "GroupId" SET DEFAULT '00000000-0000-0000-0000-000000000002';
                END IF;
            END $upgrade$;
            """);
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
