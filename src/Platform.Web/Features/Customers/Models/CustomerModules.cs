using System.ComponentModel.DataAnnotations;
using Platform.Web.Features.Channels.Models;

namespace Platform.Web.Features.Customers.Models;

public sealed class CustomerAlias
{
    public Guid CustomerId { get; set; }
    [MaxLength(Customer.MaxShortNameLength)] public string Name { get; set; } = string.Empty;
}

public sealed class CustomerChannel
{
    public Guid CustomerId { get; set; }
    public Guid ChannelId { get; set; }
    public Channel Channel { get; set; } = null!;
}

public sealed class CustomerContact
{
    public const int MaxEmailCount = 10;
    public const int MaxEmailLength = 254;
    public const int MaxAttitudeLength = 1000;

    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CustomerId { get; set; }
    [MaxLength(100)] public string Name { get; set; } = string.Empty;
    [MaxLength(100)] public string? Position { get; set; }
    public string[] Phones { get; set; } = [];
    [MaxLength(100)] public string? Salutation { get; set; }
    [MaxLength(1000)] public string? Notes { get; set; }
    [MaxLength(6)] public string? Gender { get; set; }
    public bool? IsEmployed { get; set; }
    public string[] Emails { get; set; } = [];
    [MaxLength(MaxAttitudeLength)] public string? Attitude { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
