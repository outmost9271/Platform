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
    [MaxLength(32)] public string? FollowUpType { get; set; }
    // Ordered pairs are snapshots, not live references to contacts or channels.
    public Guid[] TargetIds { get; set; } = [];
    public string[] TargetNames { get; set; } = [];
    // Legacy entries have no type and retain their original contact and method.
    public Guid? ContactId { get; set; }
    [MaxLength(100)] public string? ContactName { get; set; }
    [MaxLength(16)] public string? Method { get; set; }
    [MaxLength(MaxContentLength)] public string Content { get; set; } = string.Empty;
    [MaxLength(MaxContentLength)] public string? NextPlan { get; set; }
    // Keep the author snapshot even after account changes or deletion.
    public Guid AuthorId { get; set; }
    [MaxLength(Limits.MaxUserDataLength)] public string AuthorName { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
