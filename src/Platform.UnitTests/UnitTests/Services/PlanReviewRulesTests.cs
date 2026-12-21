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
    private static readonly MarketingContact Contact = new(Guid.NewGuid(), "李经理");
    private static readonly MarketingOpportunityItem Target = new(Customer, "甲公司", "扩容", "需求沟通", 10_000);

    private static PlanEvidence Evidence() => new(new MarketingPlanModel(Guid.NewGuid(), "week", Monday,
        Monday.AddDays(6), 1, 1, 10_000, 0, 0, [new(Project, "扩容", 10_000, Monday)], [Target],
        [new(Project, "扩容", Monday, 1, 4, [1, 4], "采购")],
        [new(Customer, "甲公司", [Contact], "引荐", Monday)]), 500,
        [new(Project, "扩容", Customer, "甲公司", 10_000, Monday)], [],
        [new(4, false, false, null, 1, 1, Monday)], [[new(Contact.Id, Contact.Name, 1, 1, Monday)]], []);

    private static PlanReviewInput Input() => new(1, "key", "完成本期沟通", "", "", "", [
        new("opportunities", 0, [Project], "", "", ""), new("projects", 0, [], "", "", ""),
        new("breakthroughs", 0, [], "achieved", "", "")]);

    [Fact]
    public void RequiresEveryOriginalRowAndRejectsDuplicateOrCrossCustomerLinks()
    {
        var evidence = Evidence();
        var input = Input();
        Assert.Null(PlanReviewRules.Validate(evidence, input));
        Assert.NotNull(PlanReviewRules.Validate(evidence, input with { Decisions = [] }));
        Assert.NotNull(PlanReviewRules.Validate(evidence with { Deals = [evidence.Deals[0] with { CustomerId = Guid.NewGuid() }] }, input));
        var other = input.Decisions[0] with { Index = 1 };
        Assert.NotNull(PlanReviewRules.Validate(evidence with { Plan = evidence.Plan with { OpportunityItems = [Target, Target] } },
            input with { Decisions = [.. input.Decisions, other] }));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void EitherWeeklyOpportunityShortfallRequiresReasonAndImprovement(bool shortOnCount)
    {
        var evidence = Evidence();
        var input = Input();
        if (shortOnCount)
        {
            var plan = evidence.Plan with { OpportunityCount = 2, OpportunityItems = [Target, Target with { Amount = 0 }] };
            evidence = evidence with { Plan = plan };
            input = input with { Decisions = [.. input.Decisions, new("opportunities", 1, [], "", "carry", "下周继续")] };
        }
        else
        {
            var plan = evidence.Plan with { OpportunityAmount = 20_000, OpportunityItems = [Target with { Amount = 20_000 }] };
            evidence = evidence with { Plan = plan };
        }
        Assert.Equal("请说明目标未达成的原因。", PlanReviewRules.Validate(evidence, input));
        input = input with { Reason = "客户调整预算" };
        Assert.Equal("请填写下期改进措施。", PlanReviewRules.Validate(evidence, input));
        Assert.Null(PlanReviewRules.Validate(evidence, input with { Improvement = "提前确认预算" }));
    }

    [Fact]
    public void ContactEffectNeedsFullCoverageAndCollaboratorsMustExplainTheirRole()
    {
        var evidence = Evidence();
        var input = Input();
        evidence.Contacts[0][0] = evidence.Contacts[0][0] with { Mine = 0 };
        Assert.NotNull(PlanReviewRules.Validate(evidence, input));
        input.Decisions[2] = input.Decisions[2] with { Action = "joint", Reason = "联合拜访" };
        Assert.Null(PlanReviewRules.Validate(evidence, input));
        evidence.Contacts[0][0] = evidence.Contacts[0][0] with { FollowUps = 0, LastDate = null };
        Assert.NotNull(PlanReviewRules.Validate(evidence, input));
    }

    [Theory]
    [InlineData(1, false, null)]
    [InlineData(null, false, null)]
    [InlineData(6, false, "lost")]
    [InlineData(4, true, null)]
    public void UnverifiedChangedAndLostProjectsNeedHandlingEvenWithFollowUps(int? stage, bool changed, string? result)
    {
        var evidence = Evidence();
        evidence.Projects[0] = evidence.Projects[0] with { Stage = stage, PathChanged = changed, Result = result };
        var input = Input();
        Assert.NotNull(PlanReviewRules.Validate(evidence, input));
        input.Decisions[1] = input.Decisions[1] with { Action = "adjust", Reason = "流程调整" };
        Assert.NotNull(PlanReviewRules.Validate(evidence, input));
        Assert.Null(PlanReviewRules.Validate(evidence, input with { Improvement = "提前确认预算" }));
    }
}
