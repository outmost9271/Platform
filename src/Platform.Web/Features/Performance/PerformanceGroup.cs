using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.Performance;

public sealed class PerformanceGroup
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public string Name { get; set; } = string.Empty;
    public Guid LeaderId { get; set; }
    // The leader always participates and is not repeated in MemberIds.
    public Guid[] MemberIds { get; set; } = [];
    public Guid[] ReviewerIds { get; set; } = [];

    [ConcurrencyCheck]
    public int Version { get; set; } = 1;
}
