using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class ReportSchema
{
    internal static async Task EnsureAsync(AppDbContext context)
    {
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
    }
}
