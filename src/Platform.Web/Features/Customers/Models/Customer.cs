using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace Platform.Web.Features.Customers.Models;

public sealed class Customer
{
    public const int MaxNameLength = 200;
    public const int MaxShortNameLength = 100;
    public static readonly string[] RegistrationStatuses =
        ["normal", "cancelled", "revoked", "revoked_not_cancelled", "abnormal", "other_abnormal", "unverified"];
    public Guid Id { get; set; } = Guid.NewGuid();
    [MaxLength(MaxNameLength)] public string FullName { get; set; } = string.Empty;
    public CustomerAlias? Alias { get; set; }
    // Aggregate convenience property; the value is stored only in the alias module.
    [NotMapped] public string? ShortName
    {
        get => Alias?.Name;
        set
        {
            if (string.IsNullOrWhiteSpace(value)) Alias = null;
            else
            {
                Alias ??= new CustomerAlias { CustomerId = Id };
                Alias.Name = value.Trim();
            }
        }
    }
    [MaxLength(32)] public string RegistrationStatus { get; set; } = "normal";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
