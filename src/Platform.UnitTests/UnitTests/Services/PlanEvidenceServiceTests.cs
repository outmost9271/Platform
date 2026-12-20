using System;
using Platform.Web.Features.MarketingPlans;
using Platform.Web.Features.MarketingPlans.Models;
using Xunit;

namespace Platform.UnitTests.UnitTests.Services;

public sealed class PlanEvidenceServiceTests
{
    private static MarketingPlanEntry Entry(string kind, DateOnly start, long version = 1,
        decimal amount = 0m, decimal performance = 0m, DateTimeOffset? closedAt = null) =>
        new(Guid.NewGuid(), kind, start, new MarketingPeriod(kind, start).End, Version: version,
            OpportunityCount: 0, OpportunityAmount: 0, PerformanceGoal: 0, CompletedAmount: version == 0 ? null : amount,
            CompletedPerformance: version == 0 ? null : performance, ClosedAt: closedAt);

    [Fact]
    public void WeeksBelongToMondaysMonthAndRetainFullResultsInStartOrder()
    {
        var december = new MarketingPeriod("month", new(2024, 12, 1));
        var closedAt = new DateTimeOffset(2025, 1, 6, 0, 0, 0, TimeSpan.Zero);
        var children = PlanEvidenceService.Children(december, [
            Entry("week", new(2025, 1, 6)),
            Entry("week", new(2024, 12, 30), 2, 123, 45.67m, closedAt),
            Entry("week", new(2024, 12, 9)),
            Entry("week", new(2024, 12, 2), version: 0),
            Entry("week", new(2024, 11, 25))
        ]);

        Assert.Equal([
            new ReviewChild("week", new(2024, 12, 2), new(2024, 12, 8), false, null, null, null),
            new ReviewChild("week", new(2024, 12, 9), new(2024, 12, 15), true, null, 0, 0),
            new ReviewChild("week", new(2024, 12, 30), new(2025, 1, 5), true, closedAt, 123, 45.67m)
        ], children);
    }

    [Fact]
    public void MatchingStartDoesNotIncludeAncestorsOrSkipLevels()
    {
        var start = new DateOnly(2024, 1, 1);
        MarketingPlanEntry[] entries = [Entry("year", start), Entry("quarter", start), Entry("month", start), Entry("week", start)];
        Assert.Equal("quarter", Assert.Single(PlanEvidenceService.Children(new("year", start), entries)).Kind);
        Assert.Equal("month", Assert.Single(PlanEvidenceService.Children(new("quarter", start), entries)).Kind);
        Assert.Equal("week", Assert.Single(PlanEvidenceService.Children(new("month", start), entries)).Kind);
        Assert.Empty(PlanEvidenceService.Children(new("week", start), entries));
    }
}
