using System.Text.Json.Serialization;

namespace Platform.Web.Features.MarketingPlans.Models;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ReviewDecision(string Kind, [property: JsonRequired] int Index,
    [property: JsonRequired] Guid? ProjectId, string Action, string Reason);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlanReviewInput([property: JsonRequired] long Version, string EvidenceKey, ReviewDecision[] Decisions);

public sealed record PlanReview(PlanEvidence Evidence, string EvidenceKey, PlanReviewInput? Input);
public sealed record PlanEvidence(MarketingPlanModel Plan, ReviewDeal[] Deals);
public sealed record ReviewDeal(Guid Id, string Name, Guid CustomerId, string CustomerName, decimal? Amount, DateOnly Date);
