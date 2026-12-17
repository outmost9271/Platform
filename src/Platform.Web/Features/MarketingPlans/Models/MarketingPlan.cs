using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Features.MarketingPlans.Models;

public sealed class MarketingPlan
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid UserId { get; set; }
    [MaxLength(7)] public string Kind { get; set; } = "";
    public DateOnly Start { get; set; }
    public long Version { get; set; }
    public int OpportunityCount { get; set; }
    [Precision(12, 2)] public decimal OpportunityAmount { get; set; }
    public string Content { get; set; } = """{"projects":[],"channels":[],"tasks":[]}""";

    // The ordered targets and tasks change together under one version. Never persist actual progress.
    internal MarketingTargets Read() => JsonSerializer.Deserialize<MarketingTargets>(Content, JsonSerializerOptions.Web)!;
    internal void Write(MarketingTargets targets) => Content = JsonSerializer.Serialize(targets, JsonSerializerOptions.Web);
}

internal sealed record MarketingTargets(ProjectTarget[] Projects, ChannelTarget[] Channels, MarketingTask[] Tasks);
// Older targets may contain an amount. Ignore it on read and write only the id on the next save.
internal sealed record ProjectTarget(Guid Id);
// Channels are hard-deleted. Keep the original label so a removed target is still identifiable.
internal sealed record ChannelTarget(Guid Id, string Name);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record MarketingTask([Required] string Title, [property: JsonRequired] bool Completed);
