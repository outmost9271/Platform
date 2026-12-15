namespace Platform.Web.Models.Request.MarketingPlans;

public sealed record MarketingBoardScope(MarketingBoardGroup[] Groups, MarketingBoardPerson[] People);
public sealed record MarketingBoardGroup(Guid Id, string Name);
public sealed record MarketingBoardPerson(Guid Id, string Name, string? GroupName);

public sealed record MarketingBoard(string Kind, DateOnly Start, DateOnly End, bool CanUseChannels, MarketingBoardItem[] Items);
public sealed record MarketingBoardItem(Guid UserId, string Name, string Status, MarketingBoardMetrics? Metrics);
public sealed record MarketingBoardMetrics(MarketingBoardAmounts Opportunities, MarketingBoardAmounts Projects,
    MarketingBoardCounts? Channels, MarketingBoardCounts Tasks);
public sealed record MarketingBoardAmounts(int Count, int Goal, decimal Amount, decimal AmountGoal);
public sealed record MarketingBoardCounts(int Count, int Goal);
