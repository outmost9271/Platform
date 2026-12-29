namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class PerformanceSchema
{
    internal const string Group = """
        "Version" > 0 AND length(btrim("Name")) > 0 AND cardinality("MemberIds") <= 99
        AND cardinality("ReviewerIds") > 0 AND NOT ("MemberIds" && "ReviewerIds")
        AND "LeaderId" <> ALL("MemberIds") AND "LeaderId" <> ALL("ReviewerIds")
        """;

    internal const string Cycle = """
        "Version" > 0 AND isfinite("Month") AND extract(day FROM "Month") = 1
        AND (NOT "ResultSubmitted" OR "PlanSubmitted") AND "LeaderId" = ANY("MemberIds")
        AND cardinality("MemberIds") BETWEEN 1 AND 100
        AND jsonb_array_length("Content"::jsonb) = cardinality("MemberIds")
        """;
}
