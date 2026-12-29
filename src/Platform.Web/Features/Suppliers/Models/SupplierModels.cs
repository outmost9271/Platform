using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.Suppliers.Models;

public sealed record SupplierInput(
    [Required, StringLength(Supplier.MaxNameLength)] string FullName,
    [StringLength(Supplier.MaxScopeLength)] string? SupplyScope = null,
    [StringLength(Supplier.MaxAddressLength)] string? Address = null,
    [StringLength(Supplier.MaxNotesLength)] string? Notes = null,
    [StringLength(Supplier.MaxPhoneLength)] string? Phone = null,
    [StringLength(Supplier.MaxEmailLength)] string? Email = null,
    [StringLength(Supplier.MaxWebsiteLength)] string? Website = null) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (new[] { FullName, SupplyScope, Address, Notes, Phone, Email, Website }.Any(value => value?.Contains('\0') == true))
            yield return new ValidationResult("Supplier fields must not contain null characters.");
    }

    public Supplier ToSupplier() => new()
    {
        FullName = FullName.Trim(),
        SupplyScope = Clean(SupplyScope),
        Phone = Clean(Phone),
        Email = Clean(Email),
        Website = Clean(Website),
        Address = Clean(Address),
        Notes = Clean(Notes)
    };

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}

public sealed record SupplierModel(Guid Id, string FullName, string? SupplyScope, string? Address, string? Notes,
    string? Phone, string? Email, string? Website)
{
    public static SupplierModel FromSupplier(Supplier supplier) => new(supplier.Id, supplier.FullName,
        supplier.SupplyScope, supplier.Address, supplier.Notes, supplier.Phone, supplier.Email, supplier.Website);
}

public sealed record SupplierListModel(SupplierModel[] Items, int Total, string RequestToken);

public sealed record SupplierContactModel(Guid Id, Guid SupplierId, string Name, string[] Phones,
    string? Salutation, string? Position, string? Notes, string? Gender, bool? IsEmployed, string[] Emails, string? Attitude)
{
    public static SupplierContactModel FromContact(SupplierContact contact) => new(contact.Id, contact.SupplierId,
        contact.Name, contact.Phones, contact.Salutation, contact.Position, contact.Notes,
        contact.Gender, contact.IsEmployed, contact.Emails, contact.Attitude);
}

public sealed record SupplierContactsModel(SupplierContactModel[] Items, int Total, int Page, string RequestToken);
