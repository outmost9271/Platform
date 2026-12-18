namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class ChannelSchema
{
    internal const string FullNameCheck = "length(btrim(\"FullName\")) > 0";
    internal const string TypeCheck = "\"ChannelType\" IN ('Core', 'HighValue', 'Standard')";
    internal const string FollowUpContentCheck = "\"Content\" ~ '[^[:space:]]'";
    internal const string FollowUpDateCheck = "\"Date\" BETWEEN DATE '0001-01-02' AND DATE '9999-12-30'";
}
