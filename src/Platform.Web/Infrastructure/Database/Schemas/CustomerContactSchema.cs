namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class CustomerContactSchema
{
    internal const string NameCheck = "length(btrim(\"Name\")) > 0";
    internal const string PhonesCheck = """
        cardinality("Phones") BETWEEN 1 AND 10 AND array_position("Phones", NULL) IS NULL
        """;
    internal const string GenderCheck = "\"Gender\" IN ('male', 'female')";
    internal const string EmailsCheck = """
        cardinality("Emails") <= 10 AND array_position("Emails", NULL) IS NULL AND array_position("Emails", '') IS NULL
        """;
}
