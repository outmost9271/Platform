using System;
using Platform.Web.Features.MarketingPlans;
using Platform.Web.Features.MarketingPlans.Models;
using Xunit;

namespace Platform.UnitTests.UnitTests.Services;

public sealed class PlanEvidenceServiceTests
{
    private static readonly Guid Customer = Guid.NewGuid();
    private static readonly Guid Project = Guid.NewGuid();
    private static readonly DateOnly Start = new(2024, 12, 30);
    private static readonly DateTimeOffset Now = new(2025, 1, 1, 0, 0, 0, TimeSpan.Zero);
    private static readonly MarketingOpportunityItem First = new(Customer, "甲公司", "扩容", "需求沟通", 10_000);
    private static readonly MarketingOpportunityItem Second = First with { Name = "续约" };

    private static PlanReview Saved()
    {
        var plan = new MarketingPlanModel(Guid.NewGuid(), "week", Start, Start.AddDays(6), 1, 2, 20_000, 0, 1, 0, 0,
            [new(Project, "扩容", 500, Start)], [First, Second],
            [new(Project, "扩容", FollowUpDate: null, CurrentStage: 1, TargetStage: 6, StagePath: [1, 4, 6],
                Description: "立项", ActualStage: 1, Completed: false)],
            [new(Customer, "甲公司", [new(Guid.NewGuid(), "李经理")], "引荐", null)]);
        var evidence = new PlanEvidence(plan, [new(Project, "扩容", Customer, "甲公司", 500, Start)]);
        var input = new PlanReviewInput(1, PlanEvidenceService.Key(evidence), [
            new("opportunities", 1, null, "stop", "暂不续约"), new("projects", 0, null, "", "等待立项"),
            new("breakthroughs", 0, null, "", "尚未拜访"), new("opportunities", 0, Project, "", "")]);
        return PlanEvidenceService.Saved(evidence, input, Now);
    }

    [Fact]
    public void EachSaveRotatesTheKeyEvenWithinOneMillisecondAndReadsAreStable()
    {
        var first = Saved();
        var second = PlanEvidenceService.Saved(first.Evidence, first.Input!, Now);
        Assert.NotEqual(first.EvidenceKey, second.EvidenceKey);
        Assert.Equal(Now.AddMilliseconds(1), second.Evidence.Plan.ReviewedAt);
        Assert.Equal(first.Evidence.Plan.Version, second.Evidence.Plan.Version);
        var latest = PlanEvidenceService.Preview(second.Evidence, second);
        Assert.Equal(second.EvidenceKey, latest.EvidenceKey);
        Assert.Equal(latest.EvidenceKey, latest.Input!.EvidenceKey);
        Assert.Null(PlanReviewRules.Validate(latest.Evidence, latest.Input));
    }

    [Fact]
    public void GrossProfitChangesInvalidateTheEvidenceKeyButKeepWorkDecisions()
    {
        var saved = Saved();
        var plan = saved.Evidence.Plan;
        var previous = PlanEvidenceService.Preview(saved.Evidence, saved);
        foreach (var changed in new[] { plan with { GrossProfitGoal = 2 }, plan with { CompletedGrossProfit = -0.01m } })
        {
            var latest = PlanEvidenceService.Preview(saved.Evidence with { Plan = changed }, saved);
            Assert.NotEqual(saved.EvidenceKey, latest.EvidenceKey);
            Assert.Equal(previous.Input!.Decisions, latest.Input!.Decisions);
        }
    }

    [Fact]
    public void EditedWorkReusesOnlyUnambiguousUnchangedTasksAtTheirNewIndices()
    {
        var saved = Saved();
        var old = saved.Evidence.Plan;
        var plan = old with
        {
            Version = 2, ReviewedAt = null, OpportunityItems = [Second, First with { Amount = 20_000 }],
            Projects = [old.Projects[0] with { TargetStage = 7 }],
            Breakthroughs = [old.Breakthroughs[0] with { Contacts = [new(Guid.NewGuid(), "李经理")] }]
        };
        var latest = PlanEvidenceService.Preview(saved.Evidence with { Plan = plan }, saved);
        Assert.Equal(plan.Version, latest.Input!.Version);
        Assert.Equal(latest.EvidenceKey, latest.Input.EvidenceKey);
        Assert.Equal([new ReviewDecision("opportunities", 0, null, "stop", "暂不续约"),
            new("opportunities", 1, Project, "", ""), new("projects", 0, null, "", ""),
            new("breakthroughs", 0, null, "", "")], latest.Input.Decisions);
        var ambiguous = plan with { OpportunityItems = [Second, Second] };
        var rows = PlanEvidenceService.Preview(saved.Evidence with { Plan = ambiguous }, saved).Input!.Decisions;
        Assert.All(rows, row => Assert.Empty(row.Reason));
    }

    [Fact]
    public void LiveCompletionAndCandidateChangesClearOnlyInvalidDecisions()
    {
        var saved = Saved();
        var old = saved.Evidence.Plan;
        var plan = old with
        {
            Projects = [old.Projects[0] with { ActualStage = 6, FollowUpDate = Start, Completed = true }],
            Breakthroughs = [old.Breakthroughs[0] with { FollowUpDate = Start }]
        };
        var evidence = new PlanEvidence(plan, [saved.Evidence.Deals[0] with { CustomerId = Guid.NewGuid() }]);
        var latest = PlanEvidenceService.Preview(evidence, saved);
        Assert.NotEqual(saved.EvidenceKey, latest.EvidenceKey);
        var rows = latest.Input!.Decisions;
        Assert.Null(rows[0].ProjectId);
        Assert.Equal("暂不续约", rows[1].Reason);
        Assert.Empty(rows[2].Reason);
        Assert.Empty(rows[3].Reason);
        Assert.NotNull(PlanReviewRules.Validate(evidence, latest.Input));
        Assert.Null(PlanEvidenceService.Preview(evidence with { Plan = plan with { Id = Guid.NewGuid() } }, saved).Input);
    }

    [Fact]
    public void ConflictingStoredClaimsDoNotPreselectTheSameProjectTwice()
    {
        var saved = Saved();
        saved.Input!.Decisions[0] = new("opportunities", 1, Project, "", "");
        var rows = PlanEvidenceService.Preview(saved.Evidence, saved).Input!.Decisions;
        Assert.Null(rows[0].ProjectId);
        Assert.Null(rows[1].ProjectId);
        Assert.Equal("等待立项", rows[2].Reason);
        Assert.Equal("尚未拜访", rows[3].Reason);
    }
}
