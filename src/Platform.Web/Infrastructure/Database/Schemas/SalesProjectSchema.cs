namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class SalesProjectSchema
{
    internal static readonly string ContactsCheck = "(\"SourceId\" IS NOT NULL OR cardinality(\"ContactIds\") > 0) AND " + SnapshotCheck("Contact");
    internal const string StateCheck = """
        ("Stage" BETWEEN 1 AND 6 AND "Result" = 'open' AND "CompletedDate" IS NULL)
        OR ("Stage" = 7 AND "Result" IN ('won','lost','invalid') AND ("CompletedDate" IS NOT NULL OR "SourceId" IS NOT NULL))
        """;
    internal static readonly string ChannelsCheck = SnapshotCheck("Channel");

    private static string SnapshotCheck(string prefix) => $"""
        cardinality("{prefix}Ids") = cardinality("{prefix}Names")
        AND array_position("{prefix}Ids", NULL) IS NULL
        AND array_position("{prefix}Ids", '00000000-0000-0000-0000-000000000000'::uuid) IS NULL
        AND array_position("{prefix}Names", NULL) IS NULL AND array_position("{prefix}Names", '') IS NULL
        """;

    internal const string StagePathCheck = "\"ProjectType\" IN ('initialContact', 'other') OR \"Stage\" IN (1, 4, 6, 7)";
    internal const string ProjectStatusCheck = "\"ProjectStatus\" IN ('committed', 'sprint', 'highRisk') OR (\"SourceId\" IS NOT NULL AND \"ProjectStatus\" = 'unknown')";
    internal const string LowRiskCheck = "NOT \"IsLowRisk\" OR \"ProjectStatus\" = 'sprint'";
    internal const string ProjectTypeCheck = "\"ProjectType\" IN ('initialContact', 'other', 'under100k', 'renewal')";
    internal const string ExpectedSigningDateCheck = "\"ExpectedSigningDate\" BETWEEN DATE '0001-01-02' AND DATE '9999-12-30'";
    internal const string OpportunityAmountCheck = """
        ("OpportunityAmount" IS NULL AND "SourceId" IS NOT NULL) OR
        ("OpportunityAmount" IS NOT NULL AND "OpportunityAmount" BETWEEN 0.01 AND 9999999999.99 AND scale("OpportunityAmount") <= 2)
        """;
    internal const string EstimatedGrossProfitCheck = """
        ("EstimatedGrossProfit" IS NULL AND "SourceId" IS NOT NULL) OR
        ("EstimatedGrossProfit" IS NOT NULL AND "OpportunityAmount" IS NOT NULL
            AND "EstimatedGrossProfit" BETWEEN 0.01 AND "OpportunityAmount" AND scale("EstimatedGrossProfit") <= 2)
        """;
    internal const string AnalysisVersionCheck = "\"Version\" > 0";
    internal const string ArchiveContentCheck = """
        (jsonb_typeof("Content"::jsonb->'items') = 'object' AND "Content"::jsonb->'items' <> '{}'::jsonb) IS TRUE
        """;
}
