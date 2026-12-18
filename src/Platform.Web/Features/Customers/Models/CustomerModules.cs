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

public sealed class CustomerContact : ContactRecord
{
    public Guid CustomerId { get; set; }
}
