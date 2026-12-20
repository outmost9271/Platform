using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace Platform.Web.Features.MarketingPlans.Models;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record MarketingPlanEntryInput([Required] string Kind, [Required] string Date);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record MarketingPlanInput(
    [Required] string Kind, [Required] string Date,
    [Range(0, 999999)] int? OpportunityCount,
    [property: JsonRequired] decimal OpportunityAmount,
    [property: JsonRequired] long PerformanceTarget,
    [MaxLength(100)] Guid[]? ProjectIds,
    [MaxLength(100)] Guid[]? ChannelIds,
    [MaxLength(50)] MarketingTask[]? Tasks,
    long? Version = null) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (OpportunityAmount is < 0 or > 9999999999.99m || decimal.Round(OpportunityAmount, 2) != OpportunityAmount)
            yield return new ValidationResult("商机金额应在 0 至 9999999999.99 之间，最多两位小数。", [nameof(OpportunityAmount)]);
        if (PerformanceTarget is < 1 or > 9999999999L)
            yield return new ValidationResult("业绩目标应为 1 至 9999999999 元的整数。", [nameof(PerformanceTarget)]);
        if (Kind != "week" && (OpportunityCount != null || ProjectIds != null || ChannelIds != null || Tasks != null))
            yield return new ValidationResult("年、季、月计划只能填写商机金额和业绩目标。");
        if (Tasks != null && Tasks.Any(task => task?.Title?.Trim() is not { Length: >= 1 and <= 200 } || task.Title.Contains('\0')))
            yield return new ValidationResult("请填写 1 至 200 字的任务名称。", [nameof(Tasks)]);
    }
}

public sealed record MarketingPlanEntry(Guid Id, string Kind, DateOnly Start, DateOnly End, long Version,
    int OpportunityCount, decimal OpportunityAmount, decimal? CompletedAmount, long PerformanceTarget, decimal? CompletedPerformance);
public sealed record MarketingPlanModel(Guid Id, string Kind, DateOnly Start, DateOnly End, long Version,
    int OpportunityCount, decimal OpportunityAmount, long PerformanceTarget, decimal? CompletedPerformance,
    MarketingOpportunity[] Opportunities, MarketingProject[] Projects, MarketingChannel[] Channels, MarketingTask[] Tasks);
public sealed record MarketingOpportunity(Guid Id, string Name, decimal Amount, DateOnly Date);
public sealed record MarketingProject(Guid Id, string Name, DateOnly? FollowUpDate);
public sealed record MarketingChannel(Guid Id, string Name, DateOnly? FollowUpDate, bool Deleted);
public sealed record MarketingOption(Guid Id, string Name, string Code);
public sealed record MarketingOptions(MarketingOption[] Items, int Total);
public sealed record MarketingFollowUpTarget(Guid Id, string Name, string? Code, string? CustomerName,
    bool Completed, DateOnly? LastDate);
