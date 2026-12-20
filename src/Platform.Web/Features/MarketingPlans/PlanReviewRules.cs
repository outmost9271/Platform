using Platform.Web.Features.MarketingPlans.Models;

namespace Platform.Web.Features.MarketingPlans;

internal static class PlanReviewRules
{
    private static bool Invalid(string? value, int limit) => value == null || value.Length > limit || value.Contains('\0');
    private static bool Blank(string value) => string.IsNullOrWhiteSpace(value);

    public static string? Validate(PlanEvidence evidence, PlanReviewInput input)
    {
        var plan = evidence.Plan;
        if (Invalid(input.Summary, 2000) || Blank(input.Summary)) return "请填写本期工作总结（最多 2000 字）。";
        if (Invalid(input.Reason, 2000) || Invalid(input.Improvement, 2000) || Invalid(input.Note, 2000))
            return "请检查原因、改进措施及补充说明，每项最多 2000 字。";
        var count = plan.OpportunityItems.Length + plan.Projects.Length + plan.Breakthroughs.Length;
        if (input.Decisions?.Length != count) return "请逐项核对计划，不能新增或遗漏工作项。";

        var remaining = new HashSet<(string, int)>();
        foreach (var row in input.Decisions)
        {
            if (row == null || row.ProjectIds == null || row.Index < 0 || !remaining.Add((row.Kind, row.Index)) ||
                Invalid(row.Reason, 1000) || Invalid(row.Outcome, 24) || Invalid(row.Action, 24))
                return "请核对重复或无效的工作项及说明（最多 1000 字）。";
        }
        var missed = plan.Version == 0 || plan.CompletedPerformance < plan.PerformanceGoal ||
            (plan.Kind == "week" ? evidence.Deals.Length < plan.OpportunityCount :
                evidence.Deals.Sum(deal => deal.Amount) < plan.OpportunityAmount);
        var improve = missed;
        var deals = evidence.Deals.ToDictionary(d => d.Id);
        var claimed = new HashSet<Guid>();
        foreach (var row in input.Decisions)
        {
            if (row.Kind != "opportunities" && row.ProjectIds.Length > 0 || row.Kind != "breakthroughs" && row.Outcome != "")
                return "请核对工作项的类型和结果。";
            bool exceptional;
            var joint = false;
            switch (row.Kind)
            {
                case "opportunities" when row.Index < plan.OpportunityItems.Length:
                    foreach (var id in row.ProjectIds)
                    {
                        if (!deals.TryGetValue(id, out var deal) || deal.CustomerId != plan.OpportunityItems[row.Index].CustomerId)
                            return "只能匹配本期本人负责的同一客户新增项目。";
                        if (!claimed.Add(id)) return "同一实际项目不能重复匹配计划商机。";
                    }
                    exceptional = row.ProjectIds.Length == 0;
                    break;
                case "projects" when row.Index < plan.Projects.Length:
                    var project = evidence.Projects[row.Index];
                    var target = plan.Projects[row.Index];
                    var reached = project.Stage == 6 || project.Stage is int stage &&
                        Array.IndexOf(target.StagePath, stage) >= Array.IndexOf(target.StagePath, target.TargetStage) &&
                        target.TargetStage != 6;
                    joint = project.Mine == 0 && project.FollowUps > 0;
                    exceptional = !reached || project.PathChanged || project.Result is "lost" or "invalid" || project.Mine == 0;
                    break;
                case "breakthroughs" when row.Index < plan.Breakthroughs.Length:
                    var contacts = evidence.Contacts[row.Index];
                    var covered = contacts.All(c => c.FollowUps > 0);
                    if (row.Outcome is not ("achieved" or "contacted" or "stalled" or "changed" or "other"))
                        return "请确认每项关键人突破的实际效果。";
                    if (!covered && row.Outcome == "achieved" || row.Outcome == "contacted" && !contacts.Any(c => c.FollowUps > 0))
                        return "关键人实际效果与本期跟进覆盖不符。";
                    joint = contacts.Any(c => c.Mine == 0 && c.FollowUps > 0);
                    exceptional = row.Outcome != "achieved" || joint;
                    if (row.Outcome == "achieved" && joint && row.Action != "joint") return "含他人代录的达成项请确认协作并说明。";
                    break;
                default: return "计划明细已变化，请重新核对。";
            }
            if (exceptional)
            {
                if (row.Action is not ("carry" or "adjust" or "stop" or "handoff" or "other") && !(joint && row.Action == "joint") || Blank(row.Reason))
                    return "请为需要核对的工作选择处理方式并填写说明。";
                if (row.Action != "joint" || row.Kind != "breakthroughs" || row.Outcome != "achieved") improve = true;
            }
            else if (row.Action != "" || row.Reason != "") return "已落实事项不需要额外处理，请重新核对。";
        }
        if (missed && Blank(input.Reason)) return plan.Version == 0 ? "请说明未填报的原因。" : "请说明目标未达成的原因。";
        if (improve && Blank(input.Improvement)) return "请填写下期改进措施。";
        return null;
    }
}
