using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Models.Request.ServiceTickets;

internal static class TicketText
{
    // Same trimming rules as JavaScript String.trim; textarea line endings are stored as LF.
    private static readonly char[] TrimCharacters = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff".ToCharArray();
    public static string Normalize(string input) => input.Replace("\r\n", "\n").Replace('\r', '\n').Trim(TrimCharacters);
    public static string Title(string input) => input.Trim(TrimCharacters);
}

public sealed record ProblemLevelOption(string Value, string Label)
{
    public string Priority => Value[..2].ToUpperInvariant();
    public string GroupLabel => Priority;
}
public static class FaultHandlingCatalog
{
    public static readonly ProblemLevelOption[] Levels = [
        new("p1_data_loss", "P1-数据丢失或损坏（配置/日志/文件/快照/元数据）"),
        new("p1_security", "P1-被通报或有严重安全事件（信息泄露、勒索、银狐等）"),
        new("p1_complaint", "P1-客户投诉、遭到舆论影响或经济损失"),
        new("p1_key_function", "P1-产品关键功能不可用，但无业务影响"),
        new("p2_function_hardware", "P2-产品功能效果不达预期或关键配件硬件故障"),
        new("p2_network_business", "P2-部分网络或业务有显著影响"),
        new("p2_virus", "P2-较多终端遭受病毒感染"),
        new("p3_analysis", "P3-对业务影响有限的排查或分析类问题"),
        new("p4_consultation", "P4-咨询类问题")
    ];
}

public sealed record ProductLineInput([Required, StringLength(100)] string Name, [StringLength(1000)] string? Description = null);
public sealed record ProductLineModel(Guid Id, string Name, string Description);
public sealed record ProductLineListModel(ProductLineModel[] Items, int Total, int Page, string RequestToken);
public sealed record ChoiceModel(Guid Id, string Name);
public sealed record ContactChoiceModel(Guid Id, string Name, string[] Phones, string? Salutation);
public sealed record FaultHandlingInput([Required, StringLength(32)] string ProblemLevel, Guid ProductLineId) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (!FaultHandlingCatalog.Levels.Any(level => level.Value == ProblemLevel))
            yield return new("Select a valid problem level.", [nameof(ProblemLevel)]);
        if (ProductLineId == Guid.Empty) yield return new("Select a product line.", [nameof(ProductLineId)]);
    }
}
public sealed record CreateServiceTicketInput(Guid CustomerId, Guid? ContactId,
    [Required, StringLength(32)] string Type,
    DateOnly StartDate, [Required] FaultHandlingInput? FaultHandling, string? Title = null, string? Description = null) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (Title is not null && (TicketText.Title(Title).Length > 120 || Title.IndexOfAny(['\r', '\n', '\u0085', '\u2028', '\u2029', '\0']) >= 0))
            yield return new("问题标题可留空，填写时须为一行且不超过 120。", [nameof(Title)]);
        if (Description is not null && (TicketText.Normalize(Description).Length > 4000 || Description.Contains('\0')))
            yield return new("问题描述无效或超过 4000。", [nameof(Description)]);
        if (CustomerId == Guid.Empty) yield return new("Select a customer.", [nameof(CustomerId)]);
        if (ContactId == Guid.Empty) yield return new("Select a valid contact or leave it empty.", [nameof(ContactId)]);
        if (Type != "fault") yield return new("Select a supported ticket type.", [nameof(Type)]);
        if (StartDate == default) yield return new("Select a start date.", [nameof(StartDate)]);
        else if (StartDate > BusinessDate.Today) yield return new("The start date must not be in the future.", [nameof(StartDate)]);
    }
}
public static class FollowUpTimeSlots
{
    public static readonly string[] Values = ["morning", "afternoon", "evening"];
}
public sealed record CreateFollowUpInput([Required] string Content, DateOnly FollowUpDate,
    [Required, MinLength(1)] string[] TimeSlots,
    [Required, StringLength(16)] string HandlingMethod, [Range(1, 24)] int? TravelHours = null) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (FollowUpDate == default) yield return new("Select a follow-up date.", [nameof(FollowUpDate)]);
        else if (FollowUpDate > BusinessDate.Today) yield return new("The follow-up date must not be in the future.", [nameof(FollowUpDate)]);
        if (Content is not null && (TicketText.Normalize(Content).Length is < 1 or > 4000 || Content.Contains('\0')))
            yield return new("跟进内容无效或超过 4000。", [nameof(Content)]);
        if (TimeSlots is not null && TimeSlots.Any(slot => !FollowUpTimeSlots.Values.Contains(slot)))
            yield return new("请选择有效的时间段。", [nameof(TimeSlots)]);
        if (HandlingMethod is not ("remote" or "on_site")) yield return new("Select a handling method.", [nameof(HandlingMethod)]);
        if (HandlingMethod == "on_site" && TravelHours is null) yield return new("Enter travel hours for on-site service.", [nameof(TravelHours)]);
        if (HandlingMethod == "remote" && TravelHours is not null) yield return new("Remote service has no travel time.", [nameof(TravelHours)]);
    }
}
public sealed record CompleteTicketInput([Required] string CompletionDetails);
public sealed record ReopenTicketInput([Required] string Reason);
public sealed record CustomerChoiceModel(Guid Id, string DisplayName, string FullName);
public sealed record TicketContactModel(Guid Id, string Name, string[] Phones, string? Salutation);
public sealed record FaultHandlingModel(string ProblemLevel, Guid ProductLineId, string ProductLineName);
public sealed record ServiceTicketModel(Guid Id, Guid CustomerId, string CustomerName, TicketContactModel? Contact,
    string Type, DateOnly StartDate, string CreatedAt, FaultHandlingModel FaultHandling,
    string? CompletedAt, string? CompletionDetails, string Number, string DisplayNumber, string Title,
    string Description, string CustomerFullName, string Version, string CreatorName, string? ModifiedByName, string ModifiedAt);
public sealed record TicketListModel(ServiceTicketModel[] Items, int Total, int Page, string RequestToken, DateOnly BusinessToday, int PageSize = 30);
public sealed record TicketDetailsModel(ServiceTicketModel Ticket, string RequestToken, string Etag, DateOnly BusinessToday,
    int FollowUpCount, DateOnly? EarliestFollowUpDate, Guid? TodayFollowUpId, string? CompletedByName);
public sealed record FollowUpModel(Guid Id, string Content, string AuthorName, string CreatedAt,
    DateOnly FollowUpDate, string[] TimeSlots, string HandlingMethod, int? TravelHours, string? ModifiedByName, string? ModifiedAt);
public sealed record FollowUpListModel(FollowUpModel[] Items, int Total, int Page, string TicketVersion, int PageSize = 30);
public sealed record TicketOperationReceipt(Guid OperationId, string? OperationType, string Outcome, int? OriginalStatus,
    Guid? TicketId, Guid? FollowUpId, string? ResultingVersion, string? AppliedAt, string? FinalizedAt, bool Replayed);
