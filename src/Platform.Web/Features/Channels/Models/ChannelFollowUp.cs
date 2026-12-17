using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.Channels.Models;

public sealed class ChannelFollowUp
{
    public const int MaxContentLength = 4000;

    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid ChannelId { get; set; }
    public DateOnly Date { get; set; }
    // Snapshot the actor, as for project follow-ups, even if the account is later removed.
    public Guid UserId { get; set; }
    [MaxLength(Limits.MaxUserDataLength)] public string UserName { get; set; } = string.Empty;
    [MaxLength(MaxContentLength)] public string Content { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
