using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Platform.Web.Features.SalesProjects.Models;

public sealed class SalesProjectListQuery
{
    [Range(1, 100000)] public int Page { get; init; } = 1;
    [StringLength(200)] public string? Search { get; init; }
    public bool Mine { get; init; }
    public bool Starred { get; init; }
    public bool? IsLowRisk { get; init; }
    public Guid? CustomerId { get; init; }
    public Guid[] OwnerId { get; init; } = [];
    public string[] ProjectStatus { get; init; } = [];
    public string[] ProjectType { get; init; } = [];
    public int[] Stage { get; init; } = [];
    public string[] Result { get; init; } = [];
    public string DateField { get; init; } = "createdAt";
    public string? From { get; init; }
    public string? To { get; init; }
    public decimal? MinAmount { get; init; }
    public decimal? MaxAmount { get; init; }

    internal string? Validate(IQueryCollection query)
    {
        // Scalar binding can turn blanks into null, take just the first value or accept non-decimal numbers.
        bool InvalidSingle(string key) => query.TryGetValue(key, out var values) &&
            (values.Count != 1 || string.IsNullOrWhiteSpace(values[0]));
        bool InvalidAmount(string key, decimal? amount)
        {
            if (!query.TryGetValue(key, out var values)) return amount.HasValue;
            return values.Count != 1 || values[0] is not { } raw || !Regex.IsMatch(raw, @"\A[0-9]+(\.[0-9]{1,2})?\z") ||
                amount is null || !SalesProjectRules.ValidOpportunityAmount(amount.Value);
        }

        if (InvalidSingle("mine") || InvalidSingle("starred") || InvalidSingle("isLowRisk") || InvalidSingle("page") ||
            query["search"].Count > 1 || Search?.Contains('\0') == true)
            return "请检查项目筛选条件";
        if (InvalidSingle("dateField") || InvalidSingle("from") || InvalidSingle("to")) return "请选择有效的日期条件";
        if (InvalidSingle("customerId") || CustomerId == Guid.Empty) return "请选择客户";
        if (OwnerId.Contains(Guid.Empty)) return "请选择有效的负责销售";
        if (ProjectStatus.Any(s => !SalesProjectRules.ProjectStatuses.Contains(s))) return "请选择有效的项目状态";
        if (ProjectType.Any(t => !SalesProjectRules.ValidProjectType(t))) return "请选择有效的项目类型";
        if (query["stage"].Any(v => string.IsNullOrEmpty(v) || !v.All(char.IsAsciiDigit)) ||
            Stage.Any(s => s is < 1 or > SalesProjectRules.ClosedStage)) return "请选择有效的项目阶段";
        if (Result.Any(r => r != "open" && !SalesProjectRules.IsCompletionResult(r))) return "请选择有效的项目结果";
        if (InvalidAmount("minAmount", MinAmount) || InvalidAmount("maxAmount", MaxAmount))
            return SalesProjectRules.OpportunityAmountError;
        if (MinAmount > MaxAmount) return "商机金额下限不能超过上限";
        return null;
    }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesProjectInput(
    [Required, StringLength(200)] string Name,
    Guid CustomerId, [Required] Guid[] ContactIds, Guid OwnerId,
    [property: JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] decimal OpportunityAmount,
    [property: JsonNumberHandling(JsonNumberHandling.Strict)] decimal? EstimatedGrossProfit,
    [Required] string ProjectStatus, [Required] string ProjectType,
    [property: JsonRequired] DateOnly ExpectedSigningDate, Guid[]? ChannelIds = null,
    bool IsImportant = false, bool IsLowRisk = false, bool ContactsUnknown = false)
{
    internal void Apply(SalesProject project, string[] contactNames, string[]? channelNames)
    {
        project.Name = Name.Trim();
        project.CustomerId = CustomerId;
        project.OwnerId = OwnerId;
        project.ContactsUnknown = ContactsUnknown;
        project.ContactIds = ContactIds;
        project.ContactNames = contactNames;
        if (channelNames is not null)
        {
            project.ChannelIds = ChannelIds ?? [];
            project.ChannelNames = channelNames;
        }
        project.OpportunityAmount = OpportunityAmount;
        project.EstimatedGrossProfit = EstimatedGrossProfit ?? throw new InvalidOperationException("项目资料缺少预估毛利");
        project.ProjectStatus = ProjectStatus;
        project.IsImportant = IsImportant;
        project.IsLowRisk = IsLowRisk;
        project.ProjectType = ProjectType;
        project.ExpectedSigningDate = ExpectedSigningDate;
    }
}
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesProjectEdit(long Version, [Required] SalesProjectInput Input);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ProjectStageLayoutInput([Required] string StageLayout);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesAnalysisInput(
    [property: JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] long Version,
    [Required] Dictionary<string, SalesAnalysisItemInput> Items, bool Archive = false);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesAnalysisItemInput([Required(AllowEmptyStrings = true)] string Text, [property: JsonRequired] bool Achieved);
internal sealed record SalesAnalysisModel(Guid ProjectId, long Version, bool CanEdit, bool Closed,
    string? UpdatedAt, string? UpdatedByName, Dictionary<string, ProjectAnalysisItem> Items,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] ProjectEvent? Event = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesFollowUpInput(long Version, DateOnly Date,
    [Required, StringLength(4000)] string Content, [StringLength(4000)] string? NextPlan = null,
    Guid[]? ContactIds = null, SalesFollowUpChannelInput[]? Channels = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesFollowUpChannelInput(Guid ChannelId, [Required, MinLength(1)] Guid[] ContactIds);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesStageInput(long Version, int Stage, Dictionary<string, string> Fields, List<string> CompletedTasks,
    [StringLength(4000)] string? Requirement = null, [StringLength(2000)] string? Budget = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] Guid[]? SalesOrderIds = null);
public sealed record SalesVersionInput(long Version);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesEarlyClosingInput([property: JsonRequired] long Version, Guid? WithdrawQuoteId = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesRollbackInput(long Version, int TargetStage);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow), JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record SalesQuoteCreateInput([property: JsonRequired] long Version, [Required] string Kind = "standard");
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow), JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record SalesQuoteCopyInput([property: JsonRequired] long Version);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow), JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record SalesSimpleQuoteInput(
    [property: JsonRequired] long Version,
    [property: JsonRequired] decimal Total,
    [property: JsonRequired] decimal CostTotal);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record SalesQuoteInput(
    [property: JsonRequired] long Version,
    [Required(AllowEmptyStrings = true), StringLength(4000)] string Note,
    [property: JsonRequired] ProjectQuotePricing Pricing,
    [property: JsonRequired] string[] CompanyRoles,
    [property: JsonRequired] int WinningTier,
    [property: JsonRequired] List<SalesQuotePartnerInput> Partners,
    [Required] List<ProjectQuoteLine> Lines,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] List<ProjectQuoteContractRow>? ContractRows = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow), JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record SalesQuotePartnerInput(
    [property: JsonRequired] Guid? ChannelId,
    [property: JsonRequired] decimal Amount,
    [property: JsonRequired] string[] Roles);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesDecisionInput(long Version, [property: JsonRequired] int Step,
    [property: JsonRequired] bool Approve, [StringLength(2000)] string Opinion);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesCompletionInput(long Version);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesQuoteSubmitInput(
    [property: JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] long Version,
    [property: JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] long ApprovalVersion);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesConfigurationInput(long Version, List<ProjectApprovalRoute> Routes, Guid? DefaultRouteId,
    List<ProjectApprovalAssignment> Assignments);
