using Platform.Web.Features.MarketingPlans.Models;

namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class MarketingPlanSchema
{
    internal const string PeriodCheck = """
        ("Kind" = 'week' AND EXTRACT(ISODOW FROM "Start") = 1)
        OR (EXTRACT(DAY FROM "Start") = 1 AND (
            "Kind" = 'month'
            OR ("Kind" = 'quarter' AND EXTRACT(MONTH FROM "Start") IN (1, 4, 7, 10))
            OR ("Kind" = 'year' AND EXTRACT(MONTH FROM "Start") = 1)
        ))
        """;
    internal const string GoalsCheck = $"""
        "OpportunityCount" BETWEEN 0 AND 999999 AND "OpportunityAmount" BETWEEN 0 AND 9999999999.99
        AND (("Version" > 0 AND "PerformanceTarget" BETWEEN 1 AND 9999999999)
            OR ("Version" = 0 AND "Kind" = 'week' AND "OpportunityAmount" = 0 AND "PerformanceTarget" = 0))
        AND (("Kind" = 'week' AND "Version" > 0)
            OR ("OpportunityCount" = 0 AND "Content"::jsonb = '{MarketingPlan.EmptyContent}'::jsonb))
        """;
    internal const string UniquePeriod = "IX_MarketingPlans_UserId_Kind_Start";
}
