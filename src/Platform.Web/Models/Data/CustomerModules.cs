using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Models.Data;

public sealed class CustomerAlias
{
    public Guid CustomerId { get; set; }
    [MaxLength(Customer.MaxShortNameLength)] public string Name { get; set; } = string.Empty;
}

public sealed class CustomerContact
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CustomerId { get; set; }
    [MaxLength(100)] public string Name { get; set; } = string.Empty;
    [MaxLength(100)] public string? Position { get; set; }
    public string[] Phones { get; set; } = [];
    [MaxLength(100)] public string? Salutation { get; set; }
    [MaxLength(1000)] public string? Notes { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
