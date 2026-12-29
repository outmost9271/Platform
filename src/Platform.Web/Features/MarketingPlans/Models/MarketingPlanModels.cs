using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using System.Text.Json.Serialization;
using Platform.Web.Features.SalesProjects;

namespace Platform.Web.Features.MarketingPlans.Models;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record MarketingPlanEntryInput([Required] string Kind, [Required] string Date);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record MarketingOpportunityInput(Guid CustomerId, [Required] string Name, [Required] string Description,
    [property: JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] decimal Amount);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record MarketingProjectInput(Guid Id, int CurrentStage, int TargetStage, [Required] string Description,
    bool Restart = false);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record MarketingBreakthroughInput(Guid CustomerId, [Required] Guid[] ContactIds, [Required] string Description);

// A goal outside its period must be omitted, not sent as null. The constructor defaults apply only to omitted fields.
internal sealed class MarketingGoalConverter<T> : JsonConverter<T>
{
    public override bool HandleNull => true;

    public override T Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType is not (JsonTokenType.Number or JsonTokenType.StartArray)) throw new JsonException();
        return JsonSerializer.Deserialize<T>(ref reader, options)!;
    }

    public override void Write(Utf8JsonWriter writer, T value, JsonSerializerOptions options) =>
        JsonSerializer.Serialize(writer, value, options);
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record MarketingPlanInput(
    [Required] string Kind, [Required] string Date,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull), JsonConverter(typeof(MarketingGoalConverter<decimal?>))]
    decimal? OpportunityAmount = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull), JsonConverter(typeof(MarketingGoalConverter<decimal?>))]
    decimal? PerformanceGoal = null,
    [property: JsonRequired] long GrossProfitGoal = 0,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull), JsonConverter(typeof(MarketingGoalConverter<MarketingOpportunityInput[]>))]
    MarketingOpportunityInput[]? OpportunityItems = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull), JsonConverter(typeof(MarketingGoalConverter<MarketingProjectInput[]>))]
    MarketingProjectInput[]? Projects = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull), JsonConverter(typeof(MarketingGoalConverter<MarketingBreakthroughInput[]>))]
    MarketingBreakthroughInput[]? Breakthroughs = null,
    long? Version = null) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (TargetError() is { } message) yield return new ValidationResult(message);
    }

    private const decimal MaxAmount = 9_999_999_999.99m;
    private const string OpportunityAmountError = "商机金额应在 0 至 999999.999999 万元之间，最多六位小数。";

    // The workbench also calls SetTargets directly, without MVC model validation.
    internal string? TargetError()
    {
        static bool ValidAmount(decimal? value) => value is decimal amount && amount is >= 0 and <= MaxAmount &&
            decimal.Round(amount, 2) == amount;
        static bool ValidText(string? value, int max) => value?.Trim() is { Length: > 0 } text &&
            text.Length <= max && !text.Contains('\0');

        if (!ValidAmount(PerformanceGoal))
            return "业绩目标应在 0 至 999999.999999 万元之间，最多六位小数。";
        if (GrossProfitGoal is < 1 or > 9_999_999_999)
            return "预估毛利须为 1 至 9999999999 之间的整数（元）。";
        if (Kind == "week")
        {
            if (OpportunityAmount != null || OpportunityItems == null)
                return "周计划请提交商机明细，商机总金额由系统汇总。";
            if (OpportunityItems.Length > MarketingPlan.MaxOpportunityItems) return $"商机明细最多 {MarketingPlan.MaxOpportunityItems} 项。";
            if (OpportunityItems.Any(o => o == null || o.CustomerId == Guid.Empty ||
                    !ValidText(o.Name, 200) || !ValidText(o.Description, 1000)))
                return "请选择商机客户，填写 1 至 200 字的商机名称和 1 至 1000 字的描述。";
            if (OpportunityItems.Any(o => !ValidAmount(o.Amount))) return OpportunityAmountError;
            if (OpportunityItems.Sum(o => o.Amount) > MaxAmount) return "周计划商机总金额不能超过 999999.999999 万元。";
        }
        else
        {
            if (OpportunityItems != null) return "年、季、月计划不填写商机明细。";
            if (!ValidAmount(OpportunityAmount)) return OpportunityAmountError;
        }

        if (Projects == null || Breakthroughs == null) return "请完整提交项目推进和关键人突破。";
        if (Projects.Length > 100 || Breakthroughs.Length > 100) return "项目推进和关键人突破各最多 100 项。";
        if (Projects.Any(p => p == null || p.Id == Guid.Empty || p.CurrentStage is < 1 or > SalesProjectRules.ClosingStage ||
                p.TargetStage is < 1 or > SalesProjectRules.ClosedStage || !ValidText(p.Description, 1000)) ||
            Projects.DistinctBy(p => p.Id).Count() != Projects.Length)
            return "请选择不同的项目和有效的目标阶段，填写 1 至 1000 字的描述。";
        if (Breakthroughs.Any(b => b == null || b.CustomerId == Guid.Empty || !ValidText(b.Description, 1000) ||
                b.ContactIds is not { Length: >= 1 and <= 100 } || b.ContactIds.Contains(Guid.Empty) ||
                b.ContactIds.Distinct().Count() != b.ContactIds.Length))
            return "请为每项关键人突破选择同一客户的 1 至 100 位不同联系人，填写 1 至 1000 字的描述。";
        return null;
    }
}

public sealed record MarketingPlanEntry(Guid Id, string Kind, DateOnly Start, DateOnly End, long Version,
    int OpportunityCount, decimal OpportunityAmount, decimal PerformanceGoal, long GrossProfitGoal,
    decimal? CompletedAmount, decimal? CompletedPerformance, decimal? CompletedGrossProfit, DateTimeOffset? ReviewedAt = null);
public sealed record MarketingPlanModel(Guid Id, string Kind, DateOnly Start, DateOnly End, long Version,
    int OpportunityCount, decimal OpportunityAmount, decimal PerformanceGoal, long GrossProfitGoal,
    decimal? CompletedPerformance, decimal? CompletedGrossProfit, MarketingOpportunity[] Opportunities,
    MarketingOpportunityItem[] OpportunityItems, MarketingProject[] Projects, MarketingBreakthrough[] Breakthroughs,
    DateTimeOffset? ReviewedAt = null, bool LateEntry = false);
public sealed record MarketingOpportunity(Guid Id, string Name, decimal? Amount, DateOnly Date);
public sealed record MarketingOpportunityItem(Guid CustomerId, string CustomerName, string Name, string Description,
    [property: JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] decimal Amount);
public sealed record MarketingProject(Guid Id, string Name, DateOnly? FollowUpDate, int CurrentStage, int TargetStage,
    int[] StagePath, string Description, int? ActualStage, bool Completed);
public sealed record MarketingContact(Guid Id, string Name);
public sealed record MarketingBreakthrough(Guid CustomerId, string CustomerName, MarketingContact[] Contacts,
    string Description, DateOnly? FollowUpDate);
public sealed record MarketingOption(Guid Id, string Name, string Code, int CurrentStage, int[] StagePath);
public sealed record MarketingOptions(MarketingOption[] Items, int Total);
public sealed record MarketingFollowUpTarget(Guid Id, string Name, string? Code, string? CustomerName,
    bool Completed, DateOnly? LastDate);
