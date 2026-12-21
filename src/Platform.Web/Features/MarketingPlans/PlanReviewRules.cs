using Platform.Web.Features.MarketingPlans.Models;

namespace Platform.Web.Features.MarketingPlans;

internal static class PlanReviewRules
{
    public static string? Validate(PlanEvidence evidence, PlanReviewInput input)
    {
        var plan = evidence.Plan;
        var count = plan.OpportunityItems.Length + plan.Projects.Length + plan.Breakthroughs.Length;
        if (input.Decisions?.Length != count) return "请逐项核对计划，不能新增或遗漏工作项。";
        var seen = new HashSet<(string, int)>();
        var claimed = new HashSet<Guid>();
        foreach (var row in input.Decisions)
        {
            if (row == null || !seen.Add((row.Kind, row.Index))) return "请核对重复或无效的工作项。";
            if (DecisionError(evidence, row) is { } error) return error;
            if (row.ProjectId is Guid id && !claimed.Add(id)) return "同一实际项目不能重复匹配计划商机。";
        }
        return null;
    }

    private static string? DecisionError(PlanEvidence evidence, ReviewDecision row)
    {
        if (row.Reason == null || row.Reason.Length > 1000 || row.Reason.Contains('\0')) return "请检查说明，最多 1000 字。";
        var plan = evidence.Plan;
        if (row.Index < 0) return "计划明细已变化，请重新核对。";
        bool completed;
        switch (row.Kind)
        {
            case "opportunities" when row.Index < plan.OpportunityItems.Length:
                if (row.ProjectId is not Guid id)
                    return row.Action is ("adjust" or "stop") && !string.IsNullOrWhiteSpace(row.Reason)
                        ? null : "未匹配项目的商机请选择调整或停止，并填写说明。";
                var customerId = plan.OpportunityItems[row.Index].CustomerId;
                if (!evidence.Deals.Any(d => d.Id == id && d.CustomerId == customerId))
                    return "只能匹配本期本人负责的同一客户新增项目。";
                completed = true;
                break;
            case "projects" when row.Index < plan.Projects.Length:
                completed = plan.Projects[row.Index].Completed;
                break;
            case "breakthroughs" when row.Index < plan.Breakthroughs.Length:
                completed = plan.Breakthroughs[row.Index].FollowUpDate != null;
                break;
            default:
                return "计划明细已变化，请重新核对。";
        }
        if (row.Action != "" || row.Kind != "opportunities" && row.ProjectId != null) return "请核对工作项的类型和处理方式。";
        if (completed) return row.Reason == "" ? null : "已完成的工作不需要填写说明。";
        return string.IsNullOrWhiteSpace(row.Reason) ? "请填写未完成工作的说明。" : null;
    }

    internal static ReviewDecision[]? Reuse(PlanEvidence evidence, PlanReview? saved)
    {
        var plan = evidence.Plan;
        if (saved?.Input is not { } input || plan.Version == 0) return null;
        var old = saved.Evidence.Plan;
        if (old.Id != plan.Id || old.Version != input.Version || old.Version > plan.Version || input.EvidenceKey != saved.EvidenceKey)
            return null;

        var rows = input.Decisions.ToLookup(r => (r.Kind, r.Index));
        var claims = input.Decisions.Where(r => r.ProjectId != null).ToLookup(r => r.ProjectId);
        var result = new List<ReviewDecision>();
        Restore("opportunities", old.OpportunityItems, plan.OpportunityItems,
            o => (o.CustomerId, o.Name, o.Description, o.Amount));
        Restore("projects", old.Projects, plan.Projects,
            p => (p.Id, p.CurrentStage, p.TargetStage, string.Join(',', p.StagePath), p.Description));
        Restore("breakthroughs", old.Breakthroughs, plan.Breakthroughs,
            b => (b.CustomerId, string.Join(',', b.Contacts.Select(c => c.Id).Order()), b.Description));
        return result.ToArray();

        // Indices belong to the saved work list, not to the order in which the decisions were submitted.
        // After insertion, deletion or reordering, only unambiguous unchanged tasks can carry a decision.
        void Restore<T, TKey>(string kind, T[] before, T[] after, Func<T, TKey> identity)
        {
            var previous = before.Select(identity).ToArray();
            var current = after.Select(identity).ToArray();
            var sameOrder = previous.SequenceEqual(current);
            var positions = previous.Index().ToLookup(pair => pair.Item, pair => pair.Index);
            var occurrences = current.ToLookup(key => key);
            foreach (var (index, key) in current.Index())
            {
                var matches = positions[key];
                var oldIndex = sameOrder ? index : matches.Count() == 1 && occurrences[key].Count() == 1 ? matches.Single() : -1;
                var candidates = rows[(kind, oldIndex)];
                if (oldIndex >= 0 && candidates.Count() == 1)
                {
                    var candidate = candidates.Single() with { Index = index };
                    if ((candidate.ProjectId == null || claims[candidate.ProjectId].Count() == 1) && DecisionError(evidence, candidate) == null)
                    {
                        result.Add(candidate);
                        continue;
                    }
                }
                result.Add(new(kind, index, null, "", ""));
            }
        }
    }
}
