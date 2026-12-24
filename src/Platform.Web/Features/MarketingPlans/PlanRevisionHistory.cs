using System.Text.Json;
using Platform.Web.Features.MarketingPlans.Models;

namespace Platform.Web.Features.MarketingPlans;

// Never reconstruct the previous targets from today's customers, contacts or stages.
internal static class PlanRevisionHistory
{
    private sealed record Previous(long Version, DateTimeOffset ChangedAt, decimal PerformanceGoal,
        long GrossProfitGoal, decimal OpportunityAmount, MarketingTargets Targets);

    internal static void BeforeEdit(MarketingPlan plan)
    {
        if (plan.Version == 0) return;
        var history = JsonSerializer.Deserialize<List<Previous>>(plan.Revisions, JsonSerializerOptions.Web)!;
        history.Add(new(plan.Version, DateTimeOffset.UtcNow, plan.PerformanceGoal, plan.GrossProfitGoal,
            plan.OpportunityAmount, plan.Read()));
        plan.Revisions = JsonSerializer.Serialize(history, JsonSerializerOptions.Web);
    }
}
