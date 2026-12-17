using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

public static class MarketingPlanSchema
{
    internal const string PeriodCheck = """
        ("Kind" = 'week' AND EXTRACT(ISODOW FROM "Start") = 1)
        OR (EXTRACT(DAY FROM "Start") = 1 AND (
            "Kind" = 'month'
            OR ("Kind" = 'quarter' AND EXTRACT(MONTH FROM "Start") IN (1, 4, 7, 10))
            OR ("Kind" = 'year' AND EXTRACT(MONTH FROM "Start") = 1)
        ))
        """;
    internal const string GoalsCheck = """
        "OpportunityCount" BETWEEN 0 AND 999999 AND "OpportunityAmount" BETWEEN 0 AND 9999999999.99
        """;
    internal const string UniquePeriod = "IX_MarketingPlans_UserId_Kind_Start";

    private const string Schema = $"""
        SELECT pg_advisory_xact_lock(1789402240);
        CREATE TABLE IF NOT EXISTS "MarketingPlans" (
            "Id" uuid NOT NULL CONSTRAINT "PK_MarketingPlans" PRIMARY KEY,
            "UserId" uuid NOT NULL REFERENCES "AspNetUsers"("Id") ON DELETE CASCADE,
            "Kind" varchar(7) NOT NULL,
            "Start" date NOT NULL,
            "Version" bigint NOT NULL,
            "OpportunityCount" integer NOT NULL,
            "OpportunityAmount" numeric(12,2) NOT NULL,
            "Content" text NOT NULL,
            CONSTRAINT "CK_MarketingPlans_Period" CHECK ({PeriodCheck}),
            CONSTRAINT "CK_MarketingPlans_Goals" CHECK ({GoalsCheck})
        );
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                AND table_name = 'MarketingPlans' AND column_name = 'Kind' AND character_maximum_length < 7) THEN
                ALTER TABLE "MarketingPlans" ALTER COLUMN "Kind" TYPE varchar(7);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"MarketingPlans"'::regclass
                AND conname = 'CK_MarketingPlans_Period' AND pg_get_constraintdef(oid) LIKE '%quarter%') THEN
                ALTER TABLE "MarketingPlans" DROP CONSTRAINT IF EXISTS "CK_MarketingPlans_Period";
                ALTER TABLE "MarketingPlans" ADD CONSTRAINT "CK_MarketingPlans_Period" CHECK ({PeriodCheck});
            END IF;
        END $$;
        CREATE UNIQUE INDEX IF NOT EXISTS "{UniquePeriod}" ON "MarketingPlans"("UserId", "Kind", "Start");
        CREATE INDEX IF NOT EXISTS "IX_SalesProjects_OwnerId_CreatedAt" ON "SalesProjects"("OwnerId", "CreatedAt");
        """;

    public static Task EnsureAsync(AppDbContext context) => context.Database.ExecuteSqlRawAsync(Schema);
}
