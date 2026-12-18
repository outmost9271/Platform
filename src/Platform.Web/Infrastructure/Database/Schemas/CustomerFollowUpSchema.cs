namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class CustomerFollowUpSchema
{
    internal const string DateCheck = "\"Date\" BETWEEN DATE '0001-01-02' AND DATE '9999-12-30'";
    internal const string ContentCheck = "\"Content\" ~ '[^[:space:]]'";
    internal const string TargetsCheck = """
        cardinality("TargetIds") = cardinality("TargetNames")
        AND array_position("TargetIds", NULL) IS NULL
        AND array_position("TargetIds", '00000000-0000-0000-0000-000000000000'::uuid) IS NULL
        AND array_position("TargetNames", NULL) IS NULL AND array_position("TargetNames", '') IS NULL
        AND ("FollowUpType" = 'opportunitySource'
            OR ("FollowUpType" = 'keyContactBreakthrough' AND cardinality("TargetIds") > 0))
        """;
}
