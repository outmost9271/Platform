namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class PerformanceSchema
{
    internal const string Group = """
        "Version" > 0 AND length(btrim("Name")) > 0 AND cardinality("MemberIds") <= 99
        AND cardinality("ReviewerIds") > 0 AND NOT ("MemberIds" && "ReviewerIds")
        AND "LeaderId" <> ALL("MemberIds") AND "LeaderId" <> ALL("ReviewerIds")
        """;

    internal const string Workflow = """
        "StageVersion" BETWEEN 1 AND "Version" AND ("StageVersion" > 1 OR NOT "PlanSubmitted")
        AND (NOT "ResultSubmitted" OR "PlanFinal") AND (NOT "PlanFinal" OR "PlanSubmitted")
        AND NOT jsonb_path_exists("Content"::jsonb, '$[*].published')
        AND ("PlanSubmitted" OR NOT jsonb_path_exists("Content"::jsonb,
            '$[*].rows[*] ? (@.completion != "" || @.selfScore != null || @.leaderScore != null)'))
        """;

    internal const string Publication = """
        (NOT "PlanSubmitted" OR "PublishedContent" IS NOT NULL)
        AND ("PublishedContent" IS NULL OR ("StageVersion" > 1
            AND jsonb_array_length("PublishedContent"::jsonb) = cardinality("MemberIds")
            AND ("ResultSubmitted" OR NOT jsonb_path_exists("PublishedContent"::jsonb,
                '$[*].rows[*] ? (@.completion != "" || @.selfScore != null || @.leaderScore != null)'))))
        """;

    internal const string Cycle = """
        "Version" > 0 AND isfinite("Month") AND extract(day FROM "Month") = 1
        AND (NOT "ResultSubmitted" OR "PlanSubmitted") AND "LeaderId" = ANY("MemberIds")
        AND cardinality("MemberIds") BETWEEN 1 AND 100
        AND jsonb_array_length("Content"::jsonb) = cardinality("MemberIds")
        """;
}
