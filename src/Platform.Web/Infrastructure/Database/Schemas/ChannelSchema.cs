namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class ChannelSchema
{
    internal const string FullNameCheck = "length(btrim(\"FullName\")) > 0";
    internal const string TypeCheck = "\"ChannelType\" IN ('Core', 'HighValue', 'Standard', 'Unspecified', 'NoValue', 'Other')";
}
