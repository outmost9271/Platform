using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.Customers.Models;

public sealed class CustomerFollowUp
{
    public const int MaxContentLength = 4000;
    public const string OpportunitySource = "opportunitySource";
    public const string KeyContactBreakthrough = "keyContactBreakthrough";

    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid CustomerId { get; set; }
    public DateOnly Date { get; set; }
    [MaxLength(32)] public required string FollowUpType { get; set; }
    public bool? BreakthroughAchieved { get; set; }
    // Independent snapshots in selection order.
    public Guid[] ContactIds { get; set; } = [];
    public string[] ContactNames { get; set; } = [];
    // One aligned slot per channel/contact pair: a channel with multiple contacts repeats its ID and name.
    public Guid[] ChannelIds { get; set; } = [];
    public string[] ChannelNames { get; set; } = [];
    public Guid[] ChannelContactIds { get; set; } = [];
    public string[] ChannelContactNames { get; set; } = [];
    [MaxLength(MaxContentLength)] public string Content { get; set; } = string.Empty;
    [MaxLength(MaxContentLength)] public string? NextPlan { get; set; }
    // Keep the author snapshot even after account changes or deletion.
    public Guid AuthorId { get; set; }
    [MaxLength(Limits.MaxUserDataLength)] public string AuthorName { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
