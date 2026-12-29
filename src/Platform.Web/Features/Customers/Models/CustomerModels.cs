using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.Customers.Models;

public sealed record CreateCustomerModel(
    [Required, StringLength(Customer.MaxNameLength)] string FullName,
    [StringLength(Customer.MaxShortNameLength)] string? ShortName,
    [Required, StringLength(32)] string RegistrationStatus = "normal",
    [StringLength(Customer.MaxCreditCodeLength)] string? CreditCode = null,
    [StringLength(Customer.MaxIndustryLength)] string? Industry = null,
    [StringLength(Customer.MaxAddressLength)] string? Address = null,
    [StringLength(Customer.MaxNotesLength)] string? Notes = null) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (new[] { CreditCode, Industry, Address, Notes }.Any(value => value?.Contains('\0') == true))
            yield return new ValidationResult("Customer fields must not contain null characters.");
        if (!Customer.RegistrationStatuses.Contains(RegistrationStatus))
            yield return new ValidationResult("Select a valid registration status.", [nameof(RegistrationStatus)]);
    }
}

public sealed record CustomerModel(Guid Id, string FullName, string? ShortName, string RegistrationStatus,
    string? CreditCode, string? Industry, string? Address, string? Notes)
{
    public static CustomerModel FromCustomer(Customer customer) =>
        new(customer.Id, customer.FullName, customer.ShortName, customer.RegistrationStatus,
            customer.CreditCode, customer.Industry, customer.Address, customer.Notes);
}

public sealed record CustomerListItem(Guid Id, string FullName, string? ShortName, string RegistrationStatus, int ContactCount);

public sealed record CustomerListModel(CustomerListItem[] Items, int Total, int Page, string RequestToken);
