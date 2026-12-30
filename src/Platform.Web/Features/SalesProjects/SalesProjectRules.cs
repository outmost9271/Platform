using System.Globalization;
using System.Numerics;
using System.Text.RegularExpressions;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.SalesProjects;

public sealed record SalesStageDefinition(int Number, string Name, string[] Fields, string[] Tasks);

public static class SalesProjectRules
{
    public const int QuoteStage = 4;
    public const int ClosingStage = 6;
    public const int ClosedStage = 7;

    public static readonly SalesStageDefinition[] Stages = [
        new(1, "需求识别",
            ["问题（客户的问题是什么）", "动因（客户为什么要现在解决）", "方法（我们建议怎么做）", "价值（客户得到什么 / 谁得利）", "阻碍（什么会拦住这一单）"],
            ["客户需求明确", "时间规划清晰", "资金来源清楚"]),
        new(2, "价值认可", ["方案与产品价值", "客户反馈", "关键需求匹配"], ["放大痛点构建优势", "POC/总部/样板点", "获得关键人支持"]),
        new(3, "推动立项", ["客户决策与审批流程", "预算落实情况", "立项安排"], ["分析决策/审批流程", "获得组织认可/支持", "协助客户立项"]),
        new(QuoteStage, "引导采购", ["采购方式", "采购要求", "关键时间", "投标准备要求"], ["赢单策略/引导采购方式", "厂商/渠道竞合分析", "设计采购文件/推动挂标"]),
        new(5, "制定投标策略", ["投标策略", "材料准备说明"], ["招标文件及分析", "标书检查及投标预演", "获得评委认可和支持"]),
        new(ClosingStage, "项目完结", ["项目结果", "完结日期", "实际签约金额", "项目总结"], ["确认供货回款细节", "完成合同链签约", "完成发货确认订单"])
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
    private static readonly IReadOnlyList<int> SimplifiedPath = [1, QuoteStage, ClosingStage];
    private static readonly IReadOnlyList<string> StandardTypes = ["initialContact", "other"];
    private static readonly IReadOnlyList<string> SimplifiedTypes = ["under100k", "renewal"];
    internal static readonly IReadOnlyList<string> AllTypes = [.. StandardTypes, .. SimplifiedTypes];
    private static readonly IReadOnlyList<string> InputStatuses = ["committed", "sprint", "highRisk"];
    internal static readonly IReadOnlyList<string> ProjectStatuses = [.. InputStatuses, "unknown"];
    internal static readonly IReadOnlyList<string> CompletionResults = ["won", "lost", "invalid"];

    internal const string OpportunityAmountError = "商机金额须为 0.01 至 9,999,999,999.99 元，最多两位小数";
    internal static bool ValidOpportunityAmount(decimal amount) =>
        amount is >= 0.01m and <= 9_999_999_999.99m && amount.Scale <= 2;
    internal static bool ValidEstimatedGrossProfit(decimal? profit, decimal? amount) =>
        profit is decimal value && ValidOpportunityAmount(value) && value <= amount;
    internal static bool ValidProjectStatus(string status) => InputStatuses.Contains(status);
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

    // A source stage locates the project; it is not evidence of any earlier local work or approval.
    internal static string? ImportedProgressError(SalesProject project, ProjectContent content)
    {
        if (project.SourceId == null || project.Stage == ClosedStage) return null;
        var missing = new List<string>();
        if (string.IsNullOrWhiteSpace(project.Name)) missing.Add("项目名称");
        if (project.CustomerId == Guid.Empty) missing.Add("客户");
        if (project.ContactIds.Length == 0) missing.Add("客户联系人");
        if (project.OwnerId == Guid.Empty) missing.Add("负责销售");
        if (!ValidProjectStatus(project.ProjectStatus)) missing.Add("项目状态");
        var validType = ValidProjectType(project.ProjectType);
        if (!validType) missing.Add("项目类型");
        if (project.OpportunityAmount is not decimal amount || !ValidOpportunityAmount(amount)) missing.Add("商机金额");
        if (!ValidEstimatedGrossProfit(project.EstimatedGrossProfit, project.OpportunityAmount)) missing.Add("预估毛利");
        if (project.ExpectedSigningDate == DateOnly.MinValue || project.ExpectedSigningDate == DateOnly.MaxValue) missing.Add("预签时间");

        var basic = missing.Count == 0 ? null : $"请在「编辑项目资料」中补齐：{string.Join('、', missing)}";
        // Current-stage drafts (including procurement approval) are not prerequisites for quote submission.
        if (project.Stage == 1 || !validType) return basic;
        var prior = StagePath(project.IsSimplified).TakeWhile(number => number != project.Stage);
        var earlier = ProgressError(project.Stage, content, prior);
        return basic != null && earlier != null ? $"{basic}；{earlier}" : basic ?? earlier;
    }

    // Empty drafts do not count. Submission and approval are separate procurement requirements.
    internal static bool HasSavedQuote(ProjectContent content) => content.Quotes.Any(q => q.Lines.Count > 0);

    public static bool StageReady(int stage, ProjectContent content) => StageError(stage, content) == null;

    internal static string? StageError(int stage, ProjectContent content) => stage is < 1 or > ClosingStage
        ? "当前项目阶段不可推进" : ProgressError(stage, content, [stage]);

    // Quotes can be prepared in place. Only missing stage work requires moving back, to the first incomplete step.
    private static string? ProgressError(int current, ProjectContent content, IEnumerable<int> stages)
    {
        var errors = new List<string>();
        if (!HasSavedQuote(content)) errors.Add("请在「报价单」中保存至少一张含明细的报价单");
        foreach (var number in stages)
        {
            var definition = Stages[number - 1];
            var actions = MissingStageActions(definition, content);
            if (actions.Count == 0) continue;
            var location = number == current ? $"「{definition.Name}」：" : $"请回退到「{definition.Name}」，";
            errors.Add(location + string.Join('；', actions));
            break;
        }
        return errors.Count == 0 ? null : string.Join('；', errors);
    }

    private static List<string> MissingStageActions(SalesStageDefinition stage, ProjectContent content)
    {
        var data = content.Stages.GetValueOrDefault(stage.Number) ?? new ProjectStageData();
        var nonWinning = stage.Number == ClosingStage && data.Fields.GetValueOrDefault("项目结果") != "won";
        var fields = new List<string>();
        if (stage.Number == 1 && string.IsNullOrWhiteSpace(content.Requirement)) fields.Add("客户需求");
        if (stage.Number == 1 && string.IsNullOrWhiteSpace(content.Budget)) fields.Add("预算或资金情况");
        foreach (var field in stage.Fields)
        {
            if (nonWinning && field == "实际签约金额") continue;
            if (string.IsNullOrWhiteSpace(data.Fields.GetValueOrDefault(field))) fields.Add(field);
        }
        var actions = new List<string>();
        if (fields.Count > 0) actions.Add("填写：" + string.Join('、', fields));
        if (!nonWinning)
        {
            var tasks = stage.Tasks.Where(t => !data.CompletedTasks.Contains(t)).ToArray();
            if (tasks.Length > 0) actions.Add("勾选：" + string.Join('、', tasks));
        }
        if (stage.Number == ClosingStage && ClosingError(data, DateOnly.MinValue) is { } invalid) actions.Add(invalid);
        if (actions.Count > 0) actions.Add("保存阶段");
        if (stage.Number == QuoteStage && !QuoteApproved(content))
            actions.Add(content.Quotes.Any(q => q.Status == "pending") ? "等待报价审批通过" : "在「报价单」中提交报价并通过全部审批");
        return actions;
    }

    // Incomplete drafts are allowed. Signed amounts and fulfilment checks belong only to wins.
    internal static string? ClosingError(ProjectStageData data, DateOnly created)
    {
        var result = data.Fields.GetValueOrDefault("项目结果", "");
        if (result.Length > 0 && !IsCompletionResult(result)) return "请选择有效的项目结果";
        var date = data.Fields.GetValueOrDefault("完结日期", "");
        if (date.Length > 0 && (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day)
            || day < created || day > BusinessDate.Today)) return "完结日期须在项目创建日至今天之间";
        var amount = data.Fields.GetValueOrDefault("实际签约金额", "");
        if (result != "won" && (amount.Length > 0 || data.CompletedTasks.Count != 0)) return "仅赢单可登记签约金额和确认供货事项";
        if (amount.Length > 0 && (!System.Text.RegularExpressions.Regex.IsMatch(amount, @"\A[0-9]{1,13}(\.[0-9]{1,2})?\z")
            || !decimal.TryParse(amount, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var value)
            || value is <= 0 or > MaxTotal)) return "实际签约金额须大于零且不超过一万亿元，最多两位小数";
        return null;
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

    public static bool CanComplete(int stage, ProjectContent content, bool isSimplified) =>
        CompletionError(stage, content, isSimplified) == null;

    internal static string? CompletionError(int stage, ProjectContent content, bool isSimplified) => stage == ClosingStage
        ? ProgressError(stage, content, StagePath(isSimplified)) : "请先按流程进入「项目完结」阶段";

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

    internal const int MaxQuotePartners = 4;
    private const int MaxLines = 100;
    private const decimal MaxTotal = 1_000_000_000_000m;

    private static decimal Cents(decimal amount) => decimal.Round(amount, 2, MidpointRounding.AwayFromZero);
    private static bool ValidPrice(decimal price) => price is >= 0 and <= 100_000_000m && Cents(price) == price;

    private static decimal PurchaseAmount(ProjectQuoteLine line) => Cents(line.CostPrice * line.Quantity);

    private static Dictionary<string, decimal> ValidatePricing(ProjectQuotePricing pricing)
    {
        if (pricing is null) throw new ArgumentException("请提供报价计价方式");
        if (pricing.Rates is not { } rates) throw new ArgumentException("请提供各类别原厂折扣率");
        // Vendor discounts are required records, not inputs to purchase or sales calculations.
        if (new[] { rates.Gateway, rates.Cloud, rates.Service }.Any(rate => rate is < 0.001m or > 1 || decimal.Round(rate, 3) != rate))
            throw new ArgumentException("各类别原厂折扣率须在 0.001 至 1 之间，最多三位小数");
        var categories = new Dictionary<string, decimal> {
            ["gateway"] = pricing.Gateway, ["cloud"] = pricing.Cloud, ["service"] = pricing.Service
        };
        switch (pricing.Mode)
        {
            case "discount":
                if (pricing.Total != 0 || categories.Values.Any(target => target != 0))
                    throw new ArgumentException("按销售单价报价时，各分项和整单目标价须为零");
                break;
            case "categoryTotal":
                if (pricing.Total != 0 || categories.Values.Any(target => target is < 0 or > MaxTotal || Cents(target) != target))
                    throw new ArgumentException("分项总价须在 0 至一万亿元之间，最多两位小数，整单目标价须为零");
                break;
            case "total":
                if (pricing.Total is <= 0 or > MaxTotal || Cents(pricing.Total) != pricing.Total || categories.Values.Any(target => target != 0))
                    throw new ArgumentException("整单目标价须大于零且不超过一万亿元，最多两位小数，各分项须为零");
                break;
            default:
                throw new ArgumentException("请选择有效的报价计价方式");
        }
        return categories;
    }

    private static readonly HashSet<string> QuoteRoles = [
        "实施交付", "过单垫资", "中标投标", "商务推进", "集成总包", "售前支持", "售后维保"
    ];

    private static bool ValidRoles(string[]? roles) => roles != null && roles.Length <= QuoteRoles.Count &&
        roles.All(QuoteRoles.Contains) && roles.Distinct().Count() == roles.Length;

    internal static string? ContractChainError(ProjectQuote quote)
    {
        if (quote.Partners is not { Count: <= MaxQuotePartners } partners) return $"请提供下游渠道列表，最多 {MaxQuotePartners} 家";
        if (quote.WinningTier < 0 || quote.WinningTier > partners.Count) return "请选择我司或合同链中的一家下游渠道作为中标方";
        if (!ValidRoles(quote.CompanyRoles)) return "我司角色须为有效选项且不能重复";
        var ids = new HashSet<Guid>();
        foreach (var partner in partners)
        {
            if (partner?.ChannelId is not Guid id || id == Guid.Empty || !ids.Add(id))
                return "请选择有效的下游渠道，不能重复";
            if (string.IsNullOrWhiteSpace(partner.Name) || partner.Name.Length > Channel.MaxNameLength)
                return "下游渠道全称无效";
            if (partner.Amount is <= 0 or > MaxTotal || Cents(partner.Amount) != partner.Amount)
                return "下游渠道金额须大于零且不超过一万亿元，最多两位小数";
            if (partner.Roles is not { Length: > 0 } || !ValidRoles(partner.Roles))
                return "每家下游渠道须选择至少一个有效角色且不能重复";
        }
        return null;
    }

    private static void ValidateMaterials(IReadOnlyList<ProjectQuoteLine> lines,
        IReadOnlyDictionary<string, decimal> categories)
    {
        if (lines is not { Count: >= 1 and <= MaxLines }) throw new ArgumentException("请填写 1 至 100 条报价明细");
        var groups = new HashSet<int>();
        ProjectQuoteLine? previous = null;
        foreach (var line in lines)
        {
            if (line is null || line.GroupKey is < 1 or > 1_000_000 || string.IsNullOrWhiteSpace(line.Product) || line.Product.Length > 200)
                throw new ArgumentException("产品组编号须为 1 至 1000000 的整数，组名须为 1 至 200 字");
            if (line.Category is null || !categories.ContainsKey(line.Category)) throw new ArgumentException("请选择有效的物料类别");
            if (!groups.Add(line.GroupKey) && (previous?.GroupKey != line.GroupKey || previous.Product != line.Product || previous.Category != line.Category))
                throw new ArgumentException("同组物料须连续排列且产品组名和类别一致");
            previous = line;
            if (string.IsNullOrWhiteSpace(line.Name) || line.Name.Length > 200 ||
                string.IsNullOrWhiteSpace(line.Unit) || line.Unit.Length > 20 ||
                line.Quantity is <= 0 or > 1_000_000 || decimal.Round(line.Quantity, 3) != line.Quantity)
                throw new ArgumentException("请核对物料名称、单位和数量（最多三位小数）");
            if (line.Specification is not { Length: <= 1000 } || line.TaxRate is not { Length: <= 20 } || line.Remark is not { Length: <= 1000 })
                throw new ArgumentException("规格和备注各限 1000 字，税率限 20 字");
            if (!ValidPrice(line.CostPrice) || !ValidPrice(line.UnitPrice))
                throw new ArgumentException("采购单价和销售单价须在 0 至 1 亿元之间，最多两位小数");
        }
    }

    // Called after material validation. Printed numbers identify rows in the workbook, not internal group keys.
    internal static string? ContractRowsError(ProjectQuote quote)
    {
        if (quote.ContractRows is not { } rows) return null;
        if (rows.Count is < 1 or > 499) return "合同清单版式须包含 1 至 499 行";

        static bool Cell(string? text, int limit) => text != null && text.Length <= limit &&
            !text.Any(c => char.IsControl(c) && c is not ('\t' or '\r' or '\n'));
        static bool PositiveIndex(string value) => value.Length > 0 && value[0] != '0' && value.All(char.IsAsciiDigit);

        var lines = quote.Lines;
        var next = 0;
        string? groupNumber = null;
        int? groupKey = null;
        for (var i = 0; i < rows.Count; i++)
        {
            var row = rows[i];
            if (row == null || row.Kind is not ("group" or "item" or "note" or "blank") || row.Height is <= 0 or > 409.5m ||
                !Cell(row.Number, 64) || !Cell(row.Name, row.Kind == "note" ? 1000 : 200) || !Cell(row.Specification, 1000) ||
                !Cell(row.Quantity, 32) || !Cell(row.Unit, 20) || !Cell(row.TaxRate, 20) || !Cell(row.Remark, 1000))
                return $"合同清单第 {i + 2} 行的类型、行高或文本无效";

            var number = row.Number.Trim();
            var name = row.Name.Trim();
            if (row.Kind != "item" && (!string.IsNullOrWhiteSpace(row.Quantity) || !string.IsNullOrWhiteSpace(row.Unit) ||
                !string.IsNullOrWhiteSpace(row.TaxRate))) return $"合同清单第 {i + 2} 行不能包含数量、单位或税率";
            if (row.Kind == "blank")
            {
                if (row.Merged || number.Length != 0 || name.Length != 0 || !string.IsNullOrWhiteSpace(row.Specification) ||
                    !string.IsNullOrWhiteSpace(row.Remark)) return $"合同清单第 {i + 2} 行不是空白行";
                continue;
            }
            if (name.Length == 0 || row.Merged && !string.IsNullOrWhiteSpace(row.Specification))
                return $"请核对合同清单第 {i + 2} 行的名称和合并范围";
            if (row.Kind == "group")
            {
                // Each heading must start a new, nonempty group, even when two products have the same name.
                if (!PositiveIndex(number) || next == lines.Count || lines[next].GroupKey == groupKey || lines[next].Product.Trim() != name)
                    return $"合同清单第 {i + 2} 行的产品组与报价明细不符";
                groupNumber = number;
                groupKey = lines[next].GroupKey;
                continue;
            }

            var parts = number.Split('.');
            if (parts.Length != 2 || parts[0] != groupNumber || !PositiveIndex(parts[1]))
                return $"请核对合同清单第 {i + 2} 行的编号和所属产品组";
            if (row.Kind == "note") continue;
            if (next == lines.Count || lines[next].GroupKey != groupKey || lines[next].Name.Trim() != name ||
                !ContractQuantityMatches(row, lines[next])) return $"合同清单第 {i + 2} 行的物料、数量或单位与报价明细不符";
            next++;
        }
        return next > 0 && next == lines.Count ? null : "合同清单缺少计价物料";
    }

    private static bool ContractQuantityMatches(ProjectQuoteContractRow row, ProjectQuoteLine line)
    {
        var quantity = row.Quantity.Trim();
        var unit = row.Unit.Trim();
        // The importer infers the quantity of a billed service and assigns 项; no original amounts are retained here.
        if (quantity.Length == 0 && unit.Length == 0) return line.Unit.Trim() == "项";
        return !row.Merged && unit == line.Unit.Trim() &&
            Regex.IsMatch(quantity, @"\A(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]{1,3})?\z") &&
            decimal.TryParse(quantity, NumberStyles.AllowThousands | NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var value) &&
            value == line.Quantity;
    }

    // Allocate whole cents. Even a single target × weight can exceed decimal.MaxValue.
    private static void Allocate(IReadOnlyList<ProjectQuoteLine> lines, decimal[] amounts, decimal target, string? category = null)
    {
        if (target == 0) return;
        var weights = new List<(int Index, BigInteger Weight)>();
        var sum = BigInteger.Zero;
        for (var i = 0; i < lines.Count; i++)
        {
            var line = lines[i];
            if (category != null && line.Category != category) continue;
            var weight = new BigInteger(PurchaseAmount(line) * 100);
            if (weight.IsZero) continue;
            weights.Add((i, weight));
            sum += weight;
        }
        if (sum.IsZero) throw new ArgumentException("目标价大于零时须有采购小计大于零的物料可供分摊");

        var cents = new BigInteger(target * 100);
        var remaining = cents;
        var remainders = new List<(int Index, BigInteger Remainder)>();
        foreach (var (index, weight) in weights)
        {
            var share = BigInteger.DivRem(cents * weight, sum, out var remainder);
            amounts[index] = (decimal)share / 100m;
            remaining -= share;
            remainders.Add((index, remainder));
        }
        foreach (var item in remainders.OrderByDescending(r => r.Remainder).ThenBy(r => r.Index).Take((int)remaining))
            amounts[item.Index] += 0.01m;
    }

    internal static (List<ProjectQuoteLine> Lines, decimal Total, decimal CostTotal) CalculateQuote(ProjectQuotePricing pricing,
        IReadOnlyList<ProjectQuoteLine> lines)
    {
        var categories = ValidatePricing(pricing);
        ValidateMaterials(lines, categories);
        var amounts = new decimal[lines.Count];
        if (pricing.Mode == "total") Allocate(lines, amounts, pricing.Total);
        else if (pricing.Mode == "categoryTotal")
        {
            foreach (var (category, target) in categories) Allocate(lines, amounts, target, category);
        }

        var byUnitPrice = pricing.Mode == "discount";
        var priced = new List<ProjectQuoteLine>(lines.Count);
        decimal total = 0, cost = 0;
        for (var i = 0; i < lines.Count; i++)
        {
            var line = lines[i];
            // In total modes the rounded unit price is for display, never the source of the amount.
            var unitPrice = byUnitPrice ? line.UnitPrice : Cents(amounts[i] / line.Quantity);
            if (!ValidPrice(unitPrice)) throw new ArgumentException("销售单价不能超过 1 亿元");
            var amount = byUnitPrice ? Cents(line.Quantity * unitPrice) : amounts[i];
            priced.Add(line with { UnitPrice = unitPrice, Amount = amount });
            total += amount;
            cost += PurchaseAmount(line);
        }
        if (total <= 0 || total > MaxTotal) throw new ArgumentException("报价总额须大于零且不超过一万亿元");
        if (cost > MaxTotal) throw new ArgumentException("成本总额不能超过一万亿元");
        return (priced, total, cost);
    }

    internal static (decimal Total, decimal CostTotal) QuoteTotals(ProjectQuotePricing pricing, IReadOnlyList<ProjectQuoteLine> lines)
    {
        var calculated = CalculateQuote(pricing, lines);
        if (!calculated.Lines.SequenceEqual(lines)) throw new ArgumentException("销售单价或销售小计与计价结果不符");
        return (calculated.Total, calculated.CostTotal);
    }
}
