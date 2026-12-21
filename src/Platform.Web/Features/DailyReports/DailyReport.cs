using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Platform.Web.Features.DailyReports;

public sealed class DailyReport
{
    public const int MaxTextLength = 4000;
    public Guid Id { get; set; } = Guid.CreateVersion7();
    // Like customer follow-ups, retain the author and snapshot after account deletion.
    public Guid UserId { get; set; }
    [MaxLength(Limits.MaxUserDataLength)] public string UserName { get; set; } = "";
    public DateOnly Date { get; set; }
    [MaxLength(MaxTextLength)] public string OtherWork { get; set; } = "";
    [MaxLength(MaxTextLength)] public string Review { get; set; } = "";
    [MaxLength(MaxTextLength)] public string Tomorrow { get; set; } = "";
    public DateTimeOffset? SubmittedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public long Version { get; set; } = 1;
    [JsonIgnore] public string FollowUps { get; private set; } = "[]";

    public void SetFollowUps(DailyReportFollowUp[] items) => FollowUps = JsonSerializer.Serialize(items, JsonSerializerOptions.Web);
    internal DailyReportFollowUp[] ReadFollowUps() => JsonSerializer.Deserialize<DailyReportFollowUp[]>(FollowUps, JsonSerializerOptions.Web)!;

    internal bool CanEdit(DateOnly today) => SubmittedAt is not { } submitted ||
        today.DayNumber - BusinessDate.FromInstant(submitted).DayNumber is 0 or 1;
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record DailyReportInput([property: JsonRequired] Guid UserId, DateOnly Date,
    [property: JsonRequired] long Version, string? OtherWork, string? Review, string? Tomorrow,
    [property: JsonRequired] bool Submit);
