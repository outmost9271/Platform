namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class CustomerFollowUpSchema
{
    internal const string DateCheck = "\"Date\" BETWEEN DATE '0001-01-02' AND DATE '9999-12-30'";
    internal const string ContentCheck = "\"Content\" ~ '[^[:space:]]'";
    internal const string TargetsCheck = """
        cardinality("ContactIds") = cardinality("ContactNames")
        AND cardinality("ChannelIds") = cardinality("ChannelNames")
        AND cardinality("ChannelIds") = cardinality("ChannelContactIds")
        AND cardinality("ChannelIds") = cardinality("ChannelContactNames")
        AND array_position("ContactIds" || "ChannelIds" || "ChannelContactIds", NULL) IS NULL
        AND array_position("ContactIds" || "ChannelIds" || "ChannelContactIds", '00000000-0000-0000-0000-000000000000'::uuid) IS NULL
        AND array_position("ContactNames" || "ChannelNames" || "ChannelContactNames", NULL) IS NULL
        AND array_position("ContactNames" || "ChannelNames" || "ChannelContactNames", '') IS NULL
        AND (cardinality("ContactIds") > 0 OR cardinality("ChannelIds") > 0)
        AND (("FollowUpType" = 'opportunitySource' AND "BreakthroughAchieved" IS NULL)
            OR ("FollowUpType" = 'keyContactBreakthrough' AND "BreakthroughAchieved" IS NOT NULL
                AND cardinality("ChannelIds") = 0))
        """;
}
