using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

public static class MarketingPlanSchema
{
    internal const string PeriodCheck = """
        ("Kind" = 'week' AND EXTRACT(ISODOW FROM "Start") = 1)
        OR ("Kind" = 'month' AND EXTRACT(DAY FROM "Start") = 1)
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
            "Kind" varchar(5) NOT NULL,
            "Start" date NOT NULL,
            "Version" bigint NOT NULL,
            "OpportunityCount" integer NOT NULL,
            "OpportunityAmount" numeric(12,2) NOT NULL,
            "Content" text NOT NULL,
            CONSTRAINT "CK_MarketingPlans_Period" CHECK ({PeriodCheck}),
            CONSTRAINT "CK_MarketingPlans_Goals" CHECK ({GoalsCheck})
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "{UniquePeriod}" ON "MarketingPlans"("UserId", "Kind", "Start");
        CREATE INDEX IF NOT EXISTS "IX_SalesProjects_OwnerId_CreatedAt" ON "SalesProjects"("OwnerId", "CreatedAt");
        """;

    public static Task EnsureAsync(AppDbContext context) => context.Database.ExecuteSqlRawAsync(Schema);
}
