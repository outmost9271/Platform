using System.Text.Json;
using Platform.Web.Features.MarketingPlans.Models;

namespace Platform.Web.Features.MarketingPlans;

// Never reconstruct the previous targets from today's customers, contacts or stages.
internal static class PlanRevisionHistory
{
    private sealed record Previous(long Version, DateTimeOffset ChangedAt, decimal PerformanceGoal,
        decimal OpportunityAmount, MarketingTargets Targets);

    private static List<Previous> Read(MarketingPlan plan) =>
        JsonSerializer.Deserialize<List<Previous>>(plan.Revisions, JsonSerializerOptions.Web)!;

    internal static void BeforeEdit(MarketingPlan plan)
    {
        if (plan.Version == 0) return;
        var history = Read(plan);
        history.Add(new(plan.Version, DateTimeOffset.UtcNow, plan.PerformanceGoal, plan.OpportunityAmount, plan.Read()));
        plan.Revisions = JsonSerializer.Serialize(history, JsonSerializerOptions.Web);
    }

    internal static ReviewRevision[] ForReview(MarketingPlan plan, MarketingPlanModel current)
    {
        var names = current.Projects.ToDictionary(p => p.Id, p => p.Name);
        return Read(plan).Select(old => new ReviewRevision(old.Version, old.ChangedAt, old.PerformanceGoal,
            old.OpportunityAmount,
            [.. old.Targets.OpportunityItems.Select(o => $"{o.CustomerName} · {o.Name} · {o.Amount / 10_000} 万元 · {o.Description}")],
            [.. old.Targets.Projects.Select(p => $"{names.GetValueOrDefault(p.Id, p.Id.ToString())} · {p.CurrentStage} → {p.TargetStage} · {p.Description}")],
            [.. old.Targets.Breakthroughs.Select(b => $"{b.CustomerName} · {string.Join("、", b.Contacts.Select(c => c.Name))} · {b.Description}")]
        )).ToArray();
    }
}
