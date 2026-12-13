using System.ComponentModel.DataAnnotations;
using Platform.Web.Models.Data;

namespace Platform.Web.Models.Request.Customers;

public sealed record CreateCustomerModel(
    [Required, StringLength(Customer.MaxNameLength)] string FullName,
    [StringLength(Customer.MaxShortNameLength)] string? ShortName,
    [Required, StringLength(32)] string RegistrationStatus = "normal") : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (!Customer.RegistrationStatuses.Contains(RegistrationStatus))
            yield return new ValidationResult("Select a valid registration status.", [nameof(RegistrationStatus)]);
    }
}

public sealed record CustomerModel(Guid Id, string FullName, string? ShortName, string RegistrationStatus)
{
    public static CustomerModel FromCustomer(Customer customer) =>
        new(customer.Id, customer.FullName, customer.ShortName, customer.RegistrationStatus);
}

public sealed record CustomerListItem(Guid Id, string FullName, string? ShortName, string RegistrationStatus, int ContactCount);

public sealed record CustomerListModel(CustomerListItem[] Items, int Total, int Page, string RequestToken);
