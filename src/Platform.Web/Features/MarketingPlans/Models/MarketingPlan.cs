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
    public DateTimeOffset? ReviewedAt { get; set; }
    [JsonIgnore] public string? ReviewJson { get; set; }
    internal const int MaxOpportunityItems = 100;
    public int OpportunityCount { get; set; }
    // A fixed-scale column would round invalid amounts before the check constraint runs.
    public decimal OpportunityAmount { get; set; }
    public decimal PerformanceGoal { get; set; }
    public long GrossProfitGoal { get; set; }
    internal const string EmptyContent = """{"opportunityItems":[],"projects":[],"breakthroughs":[]}""";
    public string Content { get; set; } = EmptyContent;

    // Only editing the plan advances its version. Reviews have a separate concurrency token.
    internal MarketingTargets Read() => ReadTargets(Content);
    internal static MarketingTargets ReadTargets(string content) =>
        JsonSerializer.Deserialize<MarketingTargets>(content, JsonSerializerOptions.Web)!;
    internal void Write(MarketingTargets targets) => Content = JsonSerializer.Serialize(targets, JsonSerializerOptions.Web);

    // Editing work clears ReviewedAt but retains the last decisions for unchanged tasks.
    internal PlanReview? ReadReview() => ReviewJson == null ? null :
        JsonSerializer.Deserialize<PlanReview>(ReviewJson, JsonSerializerOptions.Web);

    internal void WriteReview(PlanReview review)
    {
        ReviewedAt = review.Evidence.Plan.ReviewedAt;
        ReviewJson = JsonSerializer.Serialize(review, JsonSerializerOptions.Web);
    }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record MarketingTargets(MarketingOpportunityItem[] OpportunityItems, ProjectTarget[] Projects,
    BreakthroughTarget[] Breakthroughs);
internal sealed record ProjectTarget(Guid Id, int CurrentStage, int TargetStage, int[] StagePath, string Description);
internal sealed record BreakthroughTarget(Guid CustomerId, string CustomerName, MarketingContact[] Contacts, string Description);
