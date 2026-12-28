using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Platform.Web.Features.Channels.Models;

namespace Platform.Web.Features.Customers.Models;

public sealed record CustomerDetailsModel(CustomerModel Customer, string RequestToken, CustomerRecordCounts Counts,
    ChannelOptionModel[]? Channels);
public sealed record CustomerRecordCounts(int Contacts, int? Projects, int Tickets, int FollowUps);
public sealed record CustomerAliasInput([StringLength(Customer.MaxShortNameLength)] string? Name);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CustomerChannelsInput([Required] Guid[] ChannelIds);

public sealed record CustomerBaseInput(
    [Required, StringLength(Customer.MaxNameLength)] string FullName,
    [Required, StringLength(32)] string RegistrationStatus,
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

public sealed record CustomerContactInput(
    [Required, StringLength(100)] string Name,
    [Required, MinLength(1), MaxLength(10)] string[] Phones,
    [StringLength(100)] string? Salutation = null,
    [StringLength(100)] string? Position = null,
    [StringLength(1000)] string? Notes = null) : IValidatableObject
{
    public string? Gender { get; init; }
    public bool? IsEmployed { get; init; }
    [MaxLength(CustomerContact.MaxEmailCount)]
    public string[]? Emails
    {
        get;
        init => field = value?.Select(email => email?.Trim() ?? string.Empty).ToArray();
    }
    [StringLength(CustomerContact.MaxAttitudeLength)]
    public string? Attitude { get; init => field = Clean(value); }

    private const string LocalPartSegment = @"[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+";
    private const string DomainSegment = @"[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?";
    private const string EmailPattern = $@"\A{LocalPartSegment}(?:\.{LocalPartSegment})*@{DomainSegment}(?:\.{DomainSegment})+\z";

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (Phones is null) yield break;
        if (Phones.Any(phone => string.IsNullOrWhiteSpace(phone) || !phone.Any(char.IsDigit) ||
            !Regex.IsMatch(phone.Trim(), @"^\+?[0-9()][0-9 ()xX#.\-]{2,39}$")))
            yield return new ValidationResult("Enter at least one valid phone number; each entry must be valid.", [nameof(Phones)]);
        if (Phones.Select(phone => phone?.Trim()).Distinct().Count() != Phones.Length)
            yield return new ValidationResult("Phone numbers must not be duplicated.", [nameof(Phones)]);

        if (Gender is not (null or "male" or "female"))
            yield return new ValidationResult("Select a valid gender.", [nameof(Gender)]);
        if (Emails is null) yield break;
        if (Emails.Any(email => email.Length > CustomerContact.MaxEmailLength || !Regex.IsMatch(email, EmailPattern)))
            yield return new ValidationResult($"Enter a valid email address of at most {CustomerContact.MaxEmailLength} characters for each entry.", [nameof(Emails)]);
        if (Emails.Distinct(StringComparer.OrdinalIgnoreCase).Count() != Emails.Length)
            yield return new ValidationResult("Email addresses must not be duplicated.", [nameof(Emails)]);
    }

    public void Apply(ContactRecord contact)
    {
        contact.Name = Name.Trim();
        contact.Position = Clean(Position);
        contact.Phones = Phones.Select(phone => phone.Trim()).ToArray();
        contact.Salutation = Clean(Salutation);
        contact.Notes = Clean(Notes);
        contact.Gender = Gender;
        contact.IsEmployed = IsEmployed;
        contact.Emails = Emails ?? [];
        contact.Attitude = Attitude;
    }
    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}

public sealed record CustomerContactModel(Guid Id, Guid CustomerId, string Name, string[] Phones,
    string? Salutation, string? Position, string? Notes, string? Gender, bool? IsEmployed, string[] Emails, string? Attitude)
{
    public static CustomerContactModel FromContact(CustomerContact contact) => new(contact.Id, contact.CustomerId,
        contact.Name, contact.Phones, contact.Salutation, contact.Position, contact.Notes,
        contact.Gender, contact.IsEmployed, contact.Emails, contact.Attitude);
}
public sealed record CustomerContactsModel(CustomerContactModel[] Items, int Total, int Page);
