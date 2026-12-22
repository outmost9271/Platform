using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.SalesProjects;

public sealed record SalesStageDefinition(int Number, string Name, string[] Fields, string[] Tasks);

public static class SalesProjectRules
{
    public const int QuoteStage = 4;

    public static readonly SalesStageDefinition[] Stages = [
        new(1, "需求识别",
            ["问题（客户的问题是什么）", "动因（客户为什么要现在解决）", "方法（我们建议怎么做）", "价值（客户得到什么 / 谁得利）", "阻碍（什么会拦住这一单）"],
            ["客户需求已梳理", "时间规划已明确", "预算或资金情况已确认", "负责销售已确认"]),
        new(2, "价值认可", ["方案与产品价值", "客户反馈", "关键需求匹配"], ["已沟通方案与产品价值", "已记录客户反馈", "已确认关键需求匹配"]),
        new(3, "推动立项", ["客户决策与审批流程", "预算落实情况", "立项安排"], ["已明确客户决策与审批流程", "已跟进预算安排", "已确认客户立项安排"]),
        new(QuoteStage, "引导采购", ["采购方式", "采购要求", "关键时间", "投标准备要求"], ["采购方式已明确", "采购要求已确认", "关键时间已确认", "投标准备要求已梳理"]),
        new(5, "制定投标策略", ["投标策略", "材料准备说明"], ["投标策略已制定", "投标材料已准备完成"])
    ];

    private static readonly HashSet<string> AnalysisKeys = [
        "coach", "process", "needs", "decisionChain", "recognition", "competitors", "partners",
        "relationship", "technology", "business", "decision", "risks", "strategy", "nextPlan"
    ];

    internal static ProjectAnalysisData Analysis(Dictionary<string, SalesAnalysisItemInput> input,
        ProjectAnalysisData? previous, DateTimeOffset time, string userName)
    {
        var updatedAt = time.ToString("O");
        var items = new Dictionary<string, ProjectAnalysisItem>();
        foreach (var (key, item) in input) {
            if (!AnalysisKeys.Contains(key) || item?.Text == null) throw new ArgumentException("项目分析项无效");
            var text = item.Text.Trim();
            if (text.Length > 4000) throw new ArgumentException("每项分析内容不能超过 4000 字");
            if (text.Length == 0) {
                if (item.Achieved) throw new ArgumentException("请填写分析内容后再标记达成");
                continue;
            }
            var old = previous?.Items.GetValueOrDefault(key);
            items[key] = old != null && text == old.Text && item.Achieved == old.Achieved
                ? old : new(text, item.Achieved, updatedAt, userName);
        }
        return new(updatedAt, userName, items);
    }

    // Stage IDs identify the saved form and approval rules. Position in the path is the visible step number.
    private static readonly IReadOnlyList<int> StandardPath = [.. Stages.Select(stage => stage.Number)];
    private static readonly IReadOnlyList<int> SimplifiedPath = [1, QuoteStage];
    private static readonly IReadOnlyList<string> StandardTypes = ["initialContact"];
    private static readonly IReadOnlyList<string> SimplifiedTypes = ["under100k", "renewal"];
    internal static readonly IReadOnlyList<string> AllTypes = [.. StandardTypes, .. SimplifiedTypes];
    internal static readonly IReadOnlyList<string> ProjectStatuses = ["committed", "sprint", "highRisk"];
    internal static readonly IReadOnlyList<string> CompletionResults = ["won", "lost", "invalid"];

    internal static bool ValidOpportunityAmount(long amount) => amount is >= 1 and <= 9_999_999_999L;
    internal static bool ValidProjectStatus(string status) => ProjectStatuses.Contains(status);
    internal static bool ValidProjectType(string type) => AllTypes.Contains(type);
    internal static bool IsCompletionResult(string result) => CompletionResults.Contains(result);

    public static bool IsSimplifiedType(string projectType)
    {
        if (SimplifiedTypes.Contains(projectType)) return true;
        if (StandardTypes.Contains(projectType)) return false;
        throw new ArgumentOutOfRangeException(nameof(projectType));
    }

    public static IReadOnlyList<int> StagePath(bool isSimplified) => isSimplified ? SimplifiedPath : StandardPath;

    internal static IReadOnlyList<string> AllowedProjectTypes(SalesProject project, ProjectContent content)
    {
        if (project.Stage == 1 && !content.Events.Any(e => e.Type is "advance" or "rollback")) return AllTypes;
        return project.IsSimplified ? SimplifiedTypes : StandardTypes;
    }

    // Only validated, persisted lines count. A note alone is not a completed cost sheet.
    internal static bool CostSheetReady(ProjectContent content) => content.CostSheet.Lines.Length > 0;

    public static bool StageReady(int stage, ProjectContent content)
    {
        if (!CostSheetReady(content) || stage is < 1 or > 5 || !content.Stages.TryGetValue(stage, out var data)) return false;
        if (stage == 1 && (string.IsNullOrWhiteSpace(content.Requirement) || string.IsNullOrWhiteSpace(content.Budget))) return false;
        if (stage == QuoteStage && !QuoteApproved(content)) return false;
        var definition = Stages[stage - 1];
        if (!definition.Tasks.All(data.CompletedTasks.Contains)) return false;
        return definition.Fields.All(f =>
            data.Fields.TryGetValue(f, out var value) && !string.IsNullOrWhiteSpace(value));
    }

    internal static bool BlocksSubmission(ProjectQuote quote) => quote.Status is "pending" or "approved";

    // Draft creation order has no business meaning. Never choose arbitrarily if the data is ambiguous.
    internal static ProjectQuote? ApprovedQuote(ProjectContent content)
    {
        ProjectQuote? approved = null;
        foreach (var quote in content.Quotes.Where(BlocksSubmission))
        {
            if (approved != null || quote.Status != "approved" || quote.WithdrawnAt != null ||
                quote.Steps.Count is < 2 or > 10 || quote.Steps.Any(step => step.Status != "approved"))
                return null;
            approved = quote;
        }
        return approved;
    }

    internal static bool QuoteApproved(ProjectContent content) => ApprovedQuote(content) != null;

    internal static bool CanWithdraw(ProjectQuote quote, Guid actorId, bool canManage) => quote.Status switch
    {
        "approved" => quote.SubmittedBy == actorId,
        "pending" => quote.SubmittedBy == actorId || canManage,
        _ => false
    };

    public static bool CanComplete(int stage, ProjectContent content, bool isSimplified)
    {
        var path = StagePath(isSimplified);
        return stage == path[^1] && path.All(number => StageReady(number, content));
    }

    internal static ProjectApprovalSettings ApprovalSettings(List<ProjectApprovalRoute> routes, Guid? defaultRouteId,
        List<ProjectApprovalAssignment> assignments)
    {
        if (routes is not { Count: > 0 }) throw new ArgumentException("请至少配置一条审批路线");
        var ids = new HashSet<Guid>();
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var normalized = new List<ProjectApprovalRoute>();
        foreach (var route in routes)
        {
            if (route is null || route.Id == Guid.Empty || !ids.Add(route.Id))
                throw new ArgumentException("审批路线编号不能为空或重复");
            var name = route.Name?.Trim();
            if (name is not { Length: >= 1 and <= 100 } || !names.Add(name))
                throw new ArgumentException("审批路线名称须为 1 至 100 字且不能重复");
            if (route.Steps is not { Count: >= 2 and <= 10 })
                throw new ArgumentException("每条审批路线须配置 2 至 10 级审批");
            var reviewers = new HashSet<Guid>();
            var steps = new List<ProjectApprover>();
            foreach (var step in route.Steps)
            {
                if (step?.Label?.Trim() is not { Length: >= 1 and <= 100 } label)
                    throw new ArgumentException("每级审批名称须为 1 至 100 字");
                if (step.UserId == Guid.Empty || !reviewers.Add(step.UserId))
                    throw new ArgumentException("请为同一条路线的每一级选择不同审批人");
                steps.Add(new(label, step.UserId));
            }
            normalized.Add(new(route.Id, name, steps));
        }
        if (defaultRouteId is not Guid id || !ids.Contains(id)) throw new ArgumentException("请选择有效的默认审批路线");
        if (assignments is null) throw new ArgumentException("请提供用户路线指派列表");
        var assigned = new HashSet<Guid>();
        foreach (var assignment in assignments)
        {
            if (assignment is null || assignment.UserId == Guid.Empty || !ids.Contains(assignment.RouteId))
                throw new ArgumentException("请指定有效的用户和审批路线");
            if (!assigned.Add(assignment.UserId)) throw new ArgumentException("每个用户最多指定一条审批路线");
        }
        return new(normalized, defaultRouteId, assignments);
    }

    private const int MaxLines = 100;
    private const decimal MaxTotal = 1_000_000_000_000m;

    internal static ProjectCostSheet CostSheet(SalesCostSheetInput input)
    {
        if (input.Lines.Length > MaxLines) throw new ArgumentException("成本明细不能超过 100 条");
        var lines = Array.ConvertAll(input.Lines, line => new ProjectQuoteLine(
            line.Name, line.Specification, line.Quantity, line.Unit, line.UnitPrice));
        var total = LinesTotal(lines);
        if (total > MaxTotal) throw new ArgumentException("成本总额不能超过一万亿元");
        return new(lines, input.Note, total);
    }

    public static decimal QuoteTotal(IReadOnlyList<ProjectQuoteLine> lines)
    {
        if (lines.Count is < 1 or > MaxLines) throw new ArgumentException("请填写 1 至 100 条报价明细");
        var total = LinesTotal(lines);
        if (total <= 0 || total > MaxTotal) throw new ArgumentException("报价总额须大于零且不超过一万亿元");
        return total;
    }

    private static decimal LinesTotal(IReadOnlyList<ProjectQuoteLine> lines)
    {
        decimal total = 0;
        foreach (var line in lines)
        {
            if (line is null || string.IsNullOrWhiteSpace(line.Name) || line.Name.Length > 200 ||
                line.Specification is null || line.Specification.Length > 1000 ||
                string.IsNullOrWhiteSpace(line.Unit) || line.Unit.Length > 20 ||
                line.Quantity <= 0 || line.Quantity > 1000000 || decimal.Round(line.Quantity, 3) != line.Quantity ||
                line.UnitPrice < 0 || line.UnitPrice > 100000000 || decimal.Round(line.UnitPrice, 2) != line.UnitPrice)
                throw new ArgumentException("请核对产品名称、单位、数量（最多三位小数）与单价（最多两位小数）");
            total += decimal.Round(line.Quantity * line.UnitPrice, 2, MidpointRounding.AwayFromZero);
        }
        return total;
    }
}
