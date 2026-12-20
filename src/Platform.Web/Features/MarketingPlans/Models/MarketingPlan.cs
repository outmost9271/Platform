using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Platform.Web.Features.MarketingPlans.Models;

public sealed class MarketingPlan
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid UserId { get; set; }
    [MaxLength(7)] public string Kind { get; set; } = "";
    public DateOnly Start { get; set; }
    public long Version { get; set; }
    public int OpportunityCount { get; set; }
    // A fixed-scale column would round invalid amounts before the check constraint runs.
    public decimal OpportunityAmount { get; set; }
    public decimal PerformanceGoal { get; set; }
    internal const string EmptyContent = """{"opportunityItems":[],"projects":[],"breakthroughs":[]}""";
    public string Content { get; set; } = EmptyContent;

    // The ordered targets change together under one version. Never persist actual progress.
    internal MarketingTargets Read() => JsonSerializer.Deserialize<MarketingTargets>(Content, JsonSerializerOptions.Web)!;
    internal void Write(MarketingTargets targets) => Content = JsonSerializer.Serialize(targets, JsonSerializerOptions.Web);
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record MarketingTargets(MarketingOpportunityItem[] OpportunityItems, ProjectTarget[] Projects,
    BreakthroughTarget[] Breakthroughs);
internal sealed record ProjectTarget(Guid Id, int CurrentStage, int TargetStage, int[] StagePath, string Description);
internal sealed record BreakthroughTarget(Guid CustomerId, string CustomerName, MarketingContact[] Contacts, string Description);
