using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Platform.Web.Features.DirectorySync;
using Xunit;

namespace Platform.UnitTests.UnitTests.Models;

public class DirectorySyncTests
{
    [Theory]
    [InlineData("旧值", "旧值", "新值", true)]
    [InlineData("旧值", "人工修改", "新值", false)]
    [InlineData("旧值", "人工修改", "旧值", false)]
    [InlineData("旧值", "新值", "新值", true)]
    [InlineData(null, "人工录入", null, false)]
    [InlineData("原有数据", "原有数据", null, false)]
    public void ReconciliationProtectsLocalChanges(string? baseline, string? local, string? incoming, bool allowed)
        => Assert.Equal(allowed, DirectoryPlan.CanWrite(baseline, local, incoming));

    [Theory]
    [InlineData("1", "Core")]
    [InlineData("2", "HighValue")]
    [InlineData("5", "Standard")]
    [InlineData("option_no_value__c", "NoValue")]
    [InlineData("4", "Other")]
    [InlineData(null, "Unspecified")]
    public void ChannelValuesDoNotDefaultToOrdinary(string? value, string expected)
        => Assert.Equal(expected, SourceRecord.ChannelType(value));

    [Fact]
    public void MissingAndIssueCountersAreNotAdditionalSourceRows()
    {
        static SyncEntry Row(string action, bool issue) => new()
            { Kind = "customer", SourceId = action, Name = action, Action = action, Issue = issue };
        var result = SyncHistory.Summarize([Row("created", true), Row("merged", false), Row("conflict", true), Row("missing", true)]).Single();
        Assert.Equal(3, result.Read);
        Assert.Equal(3, result.Issues);
        Assert.Equal(1, result.Missing);
        Assert.Equal(1, result.Merged);
        Assert.Equal(1, result.Conflict);
    }

    [Fact]
    public void ContactKeepsRealNumbersOnlyAndFlagsUnusableInput()
    {
        var row = JsonSerializer.SerializeToElement(new { name = "联系人", mobile1 = " 13800000000 ", mobile = "13800000000", tel1 = "无" });
        var item = new SourceRecord(new FxSnapshot("test", [], []), "ContactObj", "customerContact", row);
        item.Map(new Dictionary<string, string>());
        Assert.Equal(new[] { "13800000000" }, Assert.IsType<string[]>(item.Values["Phones"]));
        Assert.Single(item.Exceptions);
        Assert.Null(item.Values["IsEmployed"]);
    }

    [Fact]
    public void DirectoryTimestampsAcceptMillisecondsAndIgnoreInvalidValues()
    {
        var row = JsonSerializer.SerializeToElement(new { create_time = 1760000000000L, last_modified_time = "1760000000001" });
        var item = new SourceRecord(new FxSnapshot("test", [], []), "AccountObj", "customer", row);
        Assert.Equal(DateTimeOffset.FromUnixTimeMilliseconds(1760000000000L), item.Created);
        Assert.Equal(DateTimeOffset.FromUnixTimeMilliseconds(1760000000001L), item.Modified);
        foreach (var invalid in new[] { "0", "-1", "253402300800000", "invalid" })
        {
            var bad = JsonSerializer.SerializeToElement(new { last_modified_time = invalid });
            Assert.Null(new SourceRecord(new FxSnapshot("test", [], []), "AccountObj", "customer", bad).Modified);
        }
    }

    [Fact]
    public void InactiveSupplierIsNotAnImportOrAnAutomaticDeletion()
    {
        var row = JsonSerializer.SerializeToElement(new { life_status = "normal", is_enable = "2" });
        var item = new SourceRecord(new FxSnapshot("test", [], []), "SupplierObj", "supplier", row);
        Assert.Contains("停用", item.Exclusion);
    }
}
