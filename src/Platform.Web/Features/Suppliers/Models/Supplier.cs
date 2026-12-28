using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.Suppliers.Models;

public sealed class Supplier
{
    public const int MaxNameLength = 200;
    public const int MaxScopeLength = 1000;
    public const int MaxAddressLength = 500;
    public const int MaxNotesLength = 2000;

    public Guid Id { get; set; } = Guid.NewGuid();
    [MaxLength(MaxNameLength)] public string FullName { get; set; } = string.Empty;
    [MaxLength(MaxScopeLength)] public string? SupplyScope { get; set; }
    [MaxLength(MaxAddressLength)] public string? Address { get; set; }
    [MaxLength(MaxNotesLength)] public string? Notes { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
