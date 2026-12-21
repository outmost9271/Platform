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
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    [JsonIgnore] public string Revisions { get; set; } = "[]";
    public DateTimeOffset? ClosedAt { get; set; }
    [JsonIgnore] public string? ReviewArchive { get; set; }
    [JsonIgnore] public decimal? ArchivedAmount { get; set; }
    [JsonIgnore] public decimal? ArchivedPerformance { get; set; }
    internal const int MaxOpportunityItems = 100;
    public int OpportunityCount { get; set; }
    // A fixed-scale column would round invalid amounts before the check constraint runs.
    public decimal OpportunityAmount { get; set; }
    public decimal PerformanceGoal { get; set; }
    internal const string EmptyContent = """{"opportunityItems":[],"projects":[],"breakthroughs":[]}""";
    public string Content { get; set; } = EmptyContent;

    // The ordered targets change together under one version, independently of the final review.
    internal MarketingTargets Read() => ReadTargets(Content);
    internal static MarketingTargets ReadTargets(string content) =>
        JsonSerializer.Deserialize<MarketingTargets>(content, JsonSerializerOptions.Web)!;
    internal void Write(MarketingTargets targets) => Content = JsonSerializer.Serialize(targets, JsonSerializerOptions.Web);

    internal PlanReview? ReadReview() => ClosedAt == null ? null :
        JsonSerializer.Deserialize<PlanReview>(ReviewArchive!, JsonSerializerOptions.Web) ?? throw new JsonException();

    internal void Close(PlanReview review)
    {
        ClosedAt = review.ClosedAt;
        ReviewArchive = JsonSerializer.Serialize(review, JsonSerializerOptions.Web);
        // Keep the list projection small. An unfilled week never has reported totals, even after closure.
        var plan = review.Evidence.Plan;
        ArchivedAmount = plan.Version == 0 ? null : plan.Opportunities.Sum(p => p.Amount);
        ArchivedPerformance = plan.Version == 0 ? null : plan.CompletedPerformance;
    }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record MarketingTargets(MarketingOpportunityItem[] OpportunityItems, ProjectTarget[] Projects,
    BreakthroughTarget[] Breakthroughs);
internal sealed record ProjectTarget(Guid Id, int CurrentStage, int TargetStage, int[] StagePath, string Description);
internal sealed record BreakthroughTarget(Guid CustomerId, string CustomerName, MarketingContact[] Contacts, string Description);
