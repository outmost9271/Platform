using System;
using System.Linq;
using Platform.Web.Models.Data;
using Platform.Web.Utils;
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
