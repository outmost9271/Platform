using System;
using Platform.Web.Features.MarketingPlans;
using Platform.Web.Features.MarketingPlans.Models;
using Xunit;

namespace Platform.UnitTests.UnitTests.Services;

public sealed class PlanReviewRulesTests
{
    private static readonly Guid Customer = Guid.NewGuid();
    private static readonly Guid Project = Guid.NewGuid();
    private static readonly DateOnly Monday = new(2026, 4, 13);
    private static readonly MarketingOpportunityItem Target = new(Customer, "甲公司", "扩容", "需求沟通", 10_000);

    private static PlanEvidence Evidence() => new(new MarketingPlanModel(Guid.NewGuid(), "week", Monday,
        Monday.AddDays(6), 1, 1, 10_000, 20_000, 1, 0, 0, [new(Project, "扩容", 500, Monday)], [Target],
        [new(Project, "扩容", FollowUpDate: Monday, CurrentStage: 1, TargetStage: 4, StagePath: [1, 4, 6],
            Description: "采购", ActualStage: 4, Completed: true)],
        [new(Customer, "甲公司", [new(Guid.NewGuid(), "李经理")], "引荐", Monday)]),
        [new(Project, "扩容", Customer, "甲公司", 500, Monday)]);

    private static PlanReviewInput Input() => new(1, "key", [
        new("opportunities", 0, Project, "", ""), new("projects", 0, null, "", ""),
        new("breakthroughs", 0, null, "", "")]);

    [Fact]
    public void RequiresEachKindAndIndexOnceRegardlessOfDecisionOrderOrGoalShortfalls()
    {
        var evidence = Evidence();
        var input = Input();
        Array.Reverse(input.Decisions);
        Assert.Null(PlanReviewRules.Validate(evidence, input));
        Assert.NotNull(PlanReviewRules.Validate(evidence, input with { Decisions = [] }));
        foreach (var invalid in new ReviewDecision[] { null!, input.Decisions[1], input.Decisions[0] with { Index = -1 },
            input.Decisions[0] with { Index = 1 }, input.Decisions[0] with { Kind = "unknown" } })
        {
            input.Decisions[0] = invalid;
            Assert.NotNull(PlanReviewRules.Validate(evidence, input));
        }
    }

    [Fact]
    public void OnlyOneSameCustomerCandidateCanBeClaimedAndCannotBeShared()
    {
        var evidence = Evidence();
        var input = Input();
        Assert.Null(PlanReviewRules.Validate(evidence, input));
        Assert.NotNull(PlanReviewRules.Validate(evidence with { Deals = [] }, input));
        Assert.NotNull(PlanReviewRules.Validate(evidence with { Deals = [evidence.Deals[0] with { CustomerId = Guid.NewGuid() }] }, input));
        var second = input.Decisions[0] with { Index = 1 };
        Assert.NotNull(PlanReviewRules.Validate(evidence with { Plan = evidence.Plan with { OpportunityItems = [Target, Target] } },
            input with { Decisions = [.. input.Decisions, second] }));
    }

    [Theory]
    [InlineData("adjust", "预算调整", true)]
    [InlineData("stop", "不再跟进", true)]
    [InlineData("carry", "下周继续", false)]
    [InlineData("", "未立项", false)]
    [InlineData("adjust", " \t", false)]
    [InlineData("stop", "\0", false)]
    public void UnmatchedOpportunityNeedsAdjustOrStopAndAReason(string action, string reason, bool valid)
    {
        var input = Input();
        input.Decisions[0] = new("opportunities", 0, null, action, reason);
        Assert.Equal(valid, PlanReviewRules.Validate(Evidence(), input) == null);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    public void CompletedWorkRejectsExplanationsAndActions(int index)
    {
        var input = Input();
        var row = input.Decisions[index];
        input.Decisions[index] = row with { Reason = "多余说明" };
        Assert.NotNull(PlanReviewRules.Validate(Evidence(), input));
        input.Decisions[index] = row with { Action = "adjust" };
        Assert.NotNull(PlanReviewRules.Validate(Evidence(), input));
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    public void IncompleteProjectOrBreakthroughNeedsOnlyAReasonUpToOneThousandCharacters(int index)
    {
        var evidence = Evidence();
        // A follow-up alone does not override the project completion computed by Details.
        if (index == 1) evidence.Plan.Projects[0] = evidence.Plan.Projects[0] with { Completed = false };
        else evidence.Plan.Breakthroughs[0] = evidence.Plan.Breakthroughs[0] with { FollowUpDate = null };
        var input = Input();
        Assert.NotNull(PlanReviewRules.Validate(evidence, input));
        var valid = input.Decisions[index] with { Reason = new string('甲', 1000) };
        input.Decisions[index] = valid;
        Assert.Null(PlanReviewRules.Validate(evidence, input));
        foreach (var invalid in new[] { valid with { Reason = " " }, valid with { Reason = valid.Reason + "乙" },
            valid with { Action = "stop" }, valid with { ProjectId = Project } })
        {
            input.Decisions[index] = invalid;
            Assert.NotNull(PlanReviewRules.Validate(evidence, input));
        }
    }
}
