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
    internal const string GoalsCheck = $$"""
        "OpportunityAmount" BETWEEN 0 AND 9999999999.99 AND "OpportunityAmount" = round("OpportunityAmount", 2)
        AND ("Version" > 0 OR ("Version" = 0 AND "Kind" = 'week' AND "OpportunityAmount" = 0))
        AND CASE
            WHEN "Kind" <> 'week' OR "Version" = 0 THEN
                "OpportunityCount" = 0 AND "Content"::jsonb = '{{MarketingPlan.EmptyContent}}'::jsonb
            WHEN jsonb_typeof("Content"::jsonb -> 'opportunityItems') = 'array'
                AND jsonb_typeof("Content"::jsonb -> 'projects') = 'array'
                AND jsonb_typeof("Content"::jsonb -> 'breakthroughs') = 'array' THEN
                "Content"::jsonb - ARRAY['opportunityItems', 'projects', 'breakthroughs'] = '{}'::jsonb
                AND NOT jsonb_path_exists("Content"::jsonb, '$.*[*] ? (@.type() != "object")')
                AND "OpportunityCount" BETWEEN 0 AND 100
                AND "OpportunityCount" = jsonb_array_length("Content"::jsonb -> 'opportunityItems')
                AND jsonb_array_length("Content"::jsonb -> 'projects') <= 100
                AND jsonb_array_length("Content"::jsonb -> 'breakthroughs') <= 100
            ELSE FALSE
        END
        """;
    internal const string UniquePeriod = "IX_MarketingPlans_UserId_Kind_Start";
}
