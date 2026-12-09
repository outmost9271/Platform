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
    public void CompletionChecksAllStagesAndCurrentQuoteRatherThanHistoricalApproval()
    {
        var content = new ProjectContent { Requirement = "需求", Budget = "预算" };
        foreach (var stage in SalesProjectRules.Stages)
            content.Stages[stage.Number] = new() { Fields = stage.Fields.ToDictionary(f => f, _ => "已确认"), CompletedTasks = stage.Tasks.ToList() };
        content.Quotes.Add(new() { Status = "approved", Steps = [new() { Status = "approved" }, new() { Status = "approved" }] });
        Assert.True(SalesProjectRules.CanComplete(5, content));
        Assert.False(SalesProjectRules.CanComplete(4, content));
        content.Stages[2].CompletedTasks.Clear();
        Assert.False(SalesProjectRules.CanComplete(5, content));
        content.Stages[2].CompletedTasks = SalesProjectRules.Stages[1].Tasks.ToList();
        content.Quotes.Add(new() { Status = "draft" });
        Assert.False(SalesProjectRules.CanComplete(5, content));
    }
}
