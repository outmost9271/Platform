namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class SalesProjectSchema
{
    internal static readonly string ContactsCheck = "cardinality(\"ContactIds\") > 0 AND " + SnapshotCheck("Contact");
    internal static readonly string ChannelsCheck = SnapshotCheck("Channel");

    private static string SnapshotCheck(string prefix) => $"""
        cardinality("{prefix}Ids") = cardinality("{prefix}Names")
        AND array_position("{prefix}Ids", NULL) IS NULL
        AND array_position("{prefix}Ids", '00000000-0000-0000-0000-000000000000'::uuid) IS NULL
        AND array_position("{prefix}Names", NULL) IS NULL AND array_position("{prefix}Names", '') IS NULL
        """;

    internal const string StagePathCheck = "\"ProjectType\" = 'initialContact' OR \"Stage\" IN (1, 4, 6, 7)";
    internal const string ProjectStatusCheck = "\"ProjectStatus\" IN ('committed', 'sprint', 'highRisk')";
    internal const string LowRiskCheck = "NOT \"IsLowRisk\" OR \"ProjectStatus\" = 'sprint'";
    internal const string ProjectTypeCheck = "\"ProjectType\" IN ('initialContact', 'under100k', 'renewal')";
    internal const string ExpectedSigningDateCheck = "\"ExpectedSigningDate\" BETWEEN DATE '0001-01-02' AND DATE '9999-12-30'";
    internal const string OpportunityAmountCheck = "\"OpportunityAmount\" BETWEEN 1 AND 9999999999 AND \"OpportunityAmount\" = trunc(\"OpportunityAmount\")";
    internal const string AnalysisVersionCheck = "\"Version\" > 0";
    internal const string ArchiveContentCheck = """
        (jsonb_typeof("Content"::jsonb->'items') = 'object' AND "Content"::jsonb->'items' <> '{}'::jsonb) IS TRUE
        """;
}
