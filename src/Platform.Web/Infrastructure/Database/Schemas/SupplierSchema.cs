namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class SupplierSchema
{
    // Optional columns accept NULL, never a blank value. FullName is additionally NOT NULL.
    internal static string TrimmedText(string column) =>
        $"\"{column}\" <> '' AND \"{column}\" !~ '^[[:space:]]|[[:space:]]$'";
}
