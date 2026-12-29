using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class CustomerContactSchema
{
    internal static void Configure<TContact>(EntityTypeBuilder<TContact> entity, string tableName) where TContact : ContactRecord
    {
        entity.Property(contact => contact.Emails).HasDefaultValueSql("ARRAY[]::text[]");
        entity.ToTable(table =>
        {
            table.HasCheckConstraint($"CK_{tableName}_Name", NameCheck);
            table.HasCheckConstraint($"CK_{tableName}_Phones", PhonesCheck);
            table.HasCheckConstraint($"CK_{tableName}_Gender", GenderCheck);
            table.HasCheckConstraint($"CK_{tableName}_Emails", EmailsCheck);
        });
    }

    private const string NameCheck = "length(btrim(\"Name\")) > 0";
    private const string PhonesCheck = """
        cardinality("Phones") BETWEEN 0 AND 10 AND array_position("Phones", NULL) IS NULL
        """;
    private const string GenderCheck = "\"Gender\" IN ('male', 'female')";
    private const string EmailsCheck = """
        cardinality("Emails") <= 10 AND array_position("Emails", NULL) IS NULL AND array_position("Emails", '') IS NULL
        """;
}
