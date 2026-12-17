using System;
using System.Linq;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Shared;
using Xunit;

namespace Platform.UnitTests.UnitTests;

public sealed class SalesProjectRulesTests
{
    [Fact]
    public void QuoteUsesDecimalAndRoundsEachLineAwayFromZero()
    {
        Assert.Equal(0.02m, SalesProjectRules.QuoteTotal([
            new("服务一", "", 0.5m, "项", 0.01m), new("服务二", "", 0.5m, "项", 0.01m)
        ]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotal([]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotal([new("产品", "", -1, "项", 10)]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotal([new("产品", "", 1, "项", 1.001m)]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotal([new("产品", "", 1, "项", 0)]));
    }

    [Fact]
    public void ApprovalRoutesRequireUniqueIdsAndTrimmedNamesAndOneExistingDefault()
    {
        var route = new ProjectApprovalRoute(Guid.NewGuid(), "  Team A ", [new(" 初审 ", Guid.NewGuid()), new("复审", Guid.NewGuid())]);
        var other = route with { Id = Guid.NewGuid(), Name = "Team B" };
        var settings = SalesProjectRules.ApprovalSettings([route, other], other.Id, []);
        Assert.Equal("Team A", settings.Routes[0].Name);
        Assert.Equal("初审", settings.Routes[0].Steps[0].Label);
        Assert.Equal(other.Id, settings.RouteFor(Guid.NewGuid())!.Id);
        Assert.Throws<ArgumentException>(() => SalesProjectRules.ApprovalSettings([], null, []));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.ApprovalSettings([route], null, []));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.ApprovalSettings([route], other.Id, []));
        foreach (var invalid in new[] { other with { Id = Guid.Empty }, other with { Id = route.Id },
            other with { Name = "team a" }, other with { Name = "\t" }, other with { Name = new string('名', 101) }, null! })
            Assert.Throws<ArgumentException>(() => SalesProjectRules.ApprovalSettings([route, invalid], route.Id, []));
    }

    [Fact]
    public void ApprovalLevelsRequireTwoToTenNamedDistinctReviewersPerRoute()
    {
        var name = new string('名', 100);
        var route = new ProjectApprovalRoute(Guid.NewGuid(), $" {name} ",
            [.. Enumerable.Range(1, 10).Select(_ => new ProjectApprover($" {name} ", Guid.NewGuid()))]);
        var saved = Assert.Single(SalesProjectRules.ApprovalSettings([route], route.Id, []).Routes);
        Assert.Equal(name, saved.Name);
        Assert.All(saved.Steps, step => Assert.Equal(name, step.Label));
        var first = route.Steps[0];
        var second = route.Steps[1];
        foreach (var invalid in new[] { route with { Steps = [first] }, route with { Steps = [.. route.Steps, new("末级", Guid.NewGuid())] },
            route with { Steps = [first, first] }, route with { Steps = [first, second with { UserId = Guid.Empty }] },
            route with { Steps = [first, second with { Label = " " }] }, route with { Steps = [first, second with { Label = name + "字" }] },
            route with { Steps = [first, null!] } })
            Assert.Throws<ArgumentException>(() => SalesProjectRules.ApprovalSettings([invalid], route.Id, []));
    }

    [Fact]
    public void FirstStageRequiresBothDescriptionsDateAndEveryTask()
    {
        var date = new DateOnly(2026, 6, 15);
        var content = new ProjectContent { Requirement = "需求", Budget = "预算" };
        content.Stages[1] = new() { CompletedTasks = SalesProjectRules.Stages[0].Tasks.ToList() };
        Assert.True(SalesProjectRules.StageReady(1, content, date));
        Assert.False(SalesProjectRules.StageReady(1, content, null));
        Assert.False(SalesProjectRules.StageReady(1, content, DateOnly.MinValue));
        content.Budget = " ";
        Assert.False(SalesProjectRules.StageReady(1, content, date));
        content.Budget = "预算";
        content.Requirement = "";
        Assert.False(SalesProjectRules.StageReady(1, content, date));
        content.Requirement = "需求";
        content.Stages[1].CompletedTasks.RemoveAt(0);
        Assert.False(SalesProjectRules.StageReady(1, content, date));
    }

    [Fact]
    public void CompletionChecksAllStagesAndCurrentQuoteRatherThanHistoricalApproval()
    {
        var content = new ProjectContent { Requirement = "需求", Budget = "预算" };
        foreach (var stage in SalesProjectRules.Stages)
            content.Stages[stage.Number] = new() { Fields = stage.Fields.ToDictionary(f => f, _ => "已确认"), CompletedTasks = stage.Tasks.ToList() };
        content.Quotes.Add(new() { Status = "approved", Steps = [new() { Status = "approved" }, new() { Status = "approved" }] });
        var date = new DateOnly(2026, 6, 15);
        Assert.True(SalesProjectRules.CanComplete(5, content, date));
        Assert.False(SalesProjectRules.CanComplete(5, content, null));
        Assert.False(SalesProjectRules.CanComplete(4, content, date));
        content.Stages[2].CompletedTasks.Clear();
        Assert.False(SalesProjectRules.CanComplete(5, content, date));
        content.Stages[2].CompletedTasks = SalesProjectRules.Stages[1].Tasks.ToList();
        content.Quotes.Add(new() { Status = "draft" });
        Assert.False(SalesProjectRules.CanComplete(5, content, date));
    }
}
