using System.ComponentModel.DataAnnotations;
using System.Text.RegularExpressions;
using Platform.Web.Models.Data;

namespace Platform.Web.Models.Request.Customers;

public sealed record CustomerDetailsModel(CustomerModel Customer, string RequestToken);
public sealed record CustomerAliasInput([StringLength(Customer.MaxShortNameLength)] string? Name);
public sealed record CustomerBaseInput(
    [Required, StringLength(Customer.MaxNameLength)] string FullName,
    [Required, StringLength(32)] string RegistrationStatus) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (!Customer.RegistrationStatuses.Contains(RegistrationStatus))
            yield return new ValidationResult("Select a valid registration status.", [nameof(RegistrationStatus)]);
    }
}

public sealed record CustomerContactInput(
    [Required, StringLength(100)] string Name,
    [Required, MinLength(1), MaxLength(10)] string[] Phones,
    [StringLength(100)] string? Salutation = null,
    [StringLength(100)] string? Position = null,
    [StringLength(1000)] string? Notes = null) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (Phones is null) yield break;
        if (Phones.Any(phone => string.IsNullOrWhiteSpace(phone) || !phone.Any(char.IsDigit) ||
            !Regex.IsMatch(phone.Trim(), @"^\+?[0-9()][0-9 ()xX#.\-]{2,39}$")))
            yield return new ValidationResult("Enter at least one valid phone number; each entry must be valid.", [nameof(Phones)]);
        if (Phones.Select(phone => phone?.Trim()).Distinct().Count() != Phones.Length)
            yield return new ValidationResult("Phone numbers must not be duplicated.", [nameof(Phones)]);
    }
    public void Apply(CustomerContact contact)
    {
        contact.Name = Name.Trim();
        contact.Position = Clean(Position);
        contact.Phones = Phones.Select(phone => phone.Trim()).ToArray();
        contact.Salutation = Clean(Salutation);
        contact.Notes = Clean(Notes);
    }
    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}

public sealed record CustomerContactModel(Guid Id, Guid CustomerId, string Name, string[] Phones,
    string? Salutation, string? Position, string? Notes)
{
    public static CustomerContactModel FromContact(CustomerContact contact) => new(contact.Id, contact.CustomerId,
        contact.Name, contact.Phones, contact.Salutation, contact.Position, contact.Notes);
}
public sealed record CustomerContactsModel(CustomerContactModel[] Items, int Total, int Page);
