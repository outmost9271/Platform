using System.Text.Json.Serialization;

namespace Platform.Web.Features.MarketingPlans.Models;

// The plan version fixes the order of each work list. An index is never applied to a different version.
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ReviewDecision(string Kind, int Index, Guid[] ProjectIds, string Outcome, string Action, string Reason);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PlanReviewInput(long Version, string EvidenceKey, string Summary, string Reason,
    string Improvement, string Note, ReviewDecision[] Decisions);

public sealed record PlanReview(PlanEvidence Evidence, string EvidenceKey, DateTimeOffset? ClosedAt,
    Guid UserId, string UserName, PlanReviewInput? Input);

public sealed record PlanEvidence(MarketingPlanModel Plan, decimal? ParentAmount, ReviewDeal[] Deals,
    ReviewWin[] Wins, ReviewProject[] Projects, ReviewContact[][] Contacts, ReviewChild[] Children,
    ReviewRevision[]? Revisions = null);

public sealed record ReviewRevision(long Version, DateTimeOffset ChangedAt, decimal PerformanceGoal,
    decimal OpportunityAmount, string[] Opportunities, string[] Projects, string[] Breakthroughs);

public sealed record ReviewDeal(Guid Id, string Name, Guid CustomerId, string CustomerName, decimal Amount, DateOnly Date);
public sealed record ReviewWin(Guid Id, string Name, decimal Amount, DateOnly Date);
public sealed record ReviewProject(int? Stage, bool PathChanged, bool RolledBack, string? Result,
    int FollowUps, int Mine, DateOnly? LastDate);
public sealed record ReviewContact(Guid Id, string Name, int FollowUps, int Mine, DateOnly? LastDate);
public sealed record ReviewChild(string Kind, DateOnly Start, DateOnly End, bool Filled, DateTimeOffset? ClosedAt,
    decimal? CompletedAmount, decimal? CompletedPerformance);
