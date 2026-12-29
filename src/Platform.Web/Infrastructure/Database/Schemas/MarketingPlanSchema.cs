using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.SalesProjects;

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

    // A stored path contains editable stages only. The closed outcome is valid only as a target.
    private static string MatchesPath(bool simplified)
    {
        var path = SalesProjectRules.StagePath(simplified);
        var steps = string.Join(" && ", path.Select((number, index) => $"@.stagePath[{index}] == {number}"));
        return $"(@.stagePath.size() == {path.Count} && {steps})";
    }

    // CHECK cannot run an aggregate subquery. Project only valid yuan amounts, require one per item,
    // and pad with zeros so the same bounded JSONPath sum also handles empty and partial lists.
    private const int MaxItems = MarketingPlan.MaxOpportunityItems;
    private static readonly string WeeklySum = string.Join(" + ", Enumerable.Range(0, MaxItems).Select(i => $"$[{i}]"));
    internal static readonly string GoalsCheck = $$"""
        "PerformanceGoal" BETWEEN 0 AND 9999999999.99 AND "PerformanceGoal" = round("PerformanceGoal", 2)
        AND "OpportunityAmount" BETWEEN 0 AND 9999999999.99 AND "OpportunityAmount" = round("OpportunityAmount", 2)
        AND ("Kind" = 'week' OR "OpportunityCount" = 0)
        AND "Version" >= 0
        AND CASE
            WHEN "Version" = 0 THEN
                "PerformanceGoal" = 0 AND "GrossProfitGoal" = 0 AND "OpportunityCount" = 0 AND "OpportunityAmount" = 0
                AND "Content"::jsonb = '{{MarketingPlan.EmptyContent}}'::jsonb
            WHEN jsonb_typeof("Content"::jsonb -> 'opportunityItems') = 'array'
                AND jsonb_typeof("Content"::jsonb -> 'projects') = 'array'
                AND jsonb_typeof("Content"::jsonb -> 'breakthroughs') = 'array' THEN
                "GrossProfitGoal" BETWEEN 1 AND 9999999999
                AND "Content"::jsonb - ARRAY['opportunityItems', 'projects', 'breakthroughs'] = '{}'::jsonb
                AND NOT jsonb_path_exists("Content"::jsonb, '$.*[*] ? (@.type() != "object")')
                AND "OpportunityCount" BETWEEN 0 AND {{MaxItems}}
                AND "OpportunityCount" = jsonb_array_length("Content"::jsonb -> 'opportunityItems')
                AND ("Kind" <> 'week' OR jsonb_path_match(
                    jsonb_path_query_array("Content"::jsonb,
                        '$.opportunityItems[*] ? (@.amount.type() == "number" && @.amount >= 0
                            && @.amount <= 9999999999.99 && @.amount % 0.01 == 0).amount')
                        || to_jsonb(array_fill(0, ARRAY[{{MaxItems}}])),
                    'strict $.size() == $count + {{MaxItems}} && {{WeeklySum}} == $total',
                    jsonb_build_object('count', "OpportunityCount", 'total', "OpportunityAmount")) IS TRUE)
                AND jsonb_array_length("Content"::jsonb -> 'projects') <= 100
                AND jsonb_array_length("Content"::jsonb -> 'projects') = jsonb_array_length(jsonb_path_query_array(
                    "Content"::jsonb, '$.projects[*] ? (
                        @.stagePath.type() == "array" && !(@.stagePath[*].type() != "number")
                        && ({{MatchesPath(false)}} || {{MatchesPath(true)}})
                        && @.currentStage.type() == "number" && @.targetStage.type() == "number"
                        && @.currentStage == @.stagePath[*] && @.targetStage >= @.currentStage
                        && (@.targetStage == @.stagePath[*] || @.targetStage == {{SalesProjectRules.ClosedStage}})
                    )'))
                AND jsonb_array_length("Content"::jsonb -> 'breakthroughs') <= 100
            ELSE FALSE
        END
        """;
    internal const string ReviewCheck = """
        ("ReviewedAt" IS NULL OR "ReviewJson" IS NOT NULL)
        AND ("ReviewJson" IS NULL OR (
            "Version" > 0 AND "ReviewJson"::jsonb #>> '{evidence,plan,id}' = "Id"::text
            AND jsonb_typeof("ReviewJson"::jsonb #> '{input,decisions}') = 'array'
        ) IS TRUE)
        """;
    internal const string UniquePeriod = "IX_MarketingPlans_UserId_Kind_Start";
}
