using System.Text.Json.Serialization;

namespace Platform.Web.Features.MarketingPlans.Models;

public sealed record MarketingBoardGroup(Guid Id, string Name);

public sealed record MarketingBoardOverview(MarketingBoardGroup[] Groups, Guid? GroupId, bool CanUseChannels,
    MarketingBoardPeriods Periods, MarketingBoardMember Personal, MarketingBoardMember[] Members);
public sealed record MarketingBoardPeriods(MarketingBoardPeriod Year, MarketingBoardPeriod Quarter,
    MarketingBoardPeriod Month, MarketingBoardPeriod Week);
public sealed record MarketingBoardPeriod(string Kind, DateOnly Start, DateOnly End);
public sealed record MarketingBoardMember(Guid UserId, string Name, MarketingBoardSummary Year,
    MarketingBoardSummary Quarter, MarketingBoardSummary Month, MarketingBoardSummary Week);
public sealed record MarketingBoardSummary(string Status, MarketingBoardMetrics? Metrics, DateTimeOffset? ReviewedAt = null);

public sealed record MarketingBoardMetrics(MarketingBoardAmounts Opportunities, MarketingBoardPerformance Performance,
    MarketingBoardPerformance GrossProfit, MarketingBoardCounts Projects, MarketingBoardCounts Breakthroughs);
public sealed record MarketingBoardAmounts(int Count, int Goal, decimal Amount, decimal AmountGoal);
public sealed record MarketingBoardPerformance(decimal Amount, decimal AmountGoal);
public sealed record MarketingBoardCounts(int Count, int Goal);

public sealed record MarketingBoardCompletion(string Kind, DateOnly Start, DateOnly End, MarketingBoardWork[] Items);
public sealed record MarketingBoardWork(Guid UserId, string UserName, string Type, int Index, string Name,
    string? CustomerName, DateOnly? Date, string? Category, bool Explained)
{
    public bool Completed => Category == null;
}

public sealed record MarketingBoardDetails(string Kind, DateOnly Start, DateOnly End, string Dimension, MarketingBoardDetail[] Items);
public sealed record MarketingBoardDetail(string Type, Guid UserId, string UserName, Guid? Id, string Name,
    string? Code, string? CustomerName, [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] decimal? Amount,
    DateOnly? Date, bool Completed);
