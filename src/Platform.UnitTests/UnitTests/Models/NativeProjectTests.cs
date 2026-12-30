using System;
using System.Collections.Generic;
using System.Linq;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.SalesProjects.Models;
using Xunit;

namespace Platform.UnitTests.UnitTests.Models;

public class NativeProjectTests
{
    private static ImportedProject Source(string stage = "项目中标") => new()
    {
        SourceId = "project-1", SourceOwnerId = "123", Tenant = "test", Name = "示例项目", Stage = stage,
        CustomerId = Guid.NewGuid(), OwnerId = Guid.NewGuid(), ChannelId = Guid.NewGuid(), ChannelName = "示例渠道",
        SourceModifiedAt = DateTimeOffset.UtcNow, RunId = Guid.NewGuid()
    };

    private static ProjectDetail Detail() => new("负责人", "售前项目", "其他", null, "2026-12-10", [],
        new Dictionary<string, string> { ["问题"] = "源端问题", ["动因"] = "源端动因" });

    [Theory]
    [InlineData("1理解业务", 1, "open")]
    [InlineData("2探寻需求", 1, "open")]
    [InlineData("3影响选择", 2, "open")]
    [InlineData("4-1方案共识", 4, "open")]
    [InlineData("4-2制定投标策略", 5, "open")]
    [InlineData("项目中标", 6, "open")]
    [InlineData("已签约", 7, "won")]
    [InlineData("输单", 7, "lost")]
    [InlineData("无效", 7, "invalid")]
    public void PreservesOriginalStageAndUsesOneRecordWithoutFakeEvidence(string stage, int number, string result)
    {
        var item = Source(stage);
        var detail = Detail();
        var mapped = NativeProject.Map(item, detail, [])!;
        var native = NativeProject.Create(item, detail, mapped, DateTimeOffset.UtcNow.AddDays(-3), item.RunId);
        Assert.Equal(item.Id, native.Id);
        Assert.Equal(item.SourceId, native.SourceId);
        Assert.Equal(stage, native.SourceStage);
        Assert.Equal(number, native.Stage);
        Assert.Equal(result, native.Result);
        Assert.Empty(native.ContactIds);
        Assert.Null(native.OpportunityAmount);
        Assert.Null(native.EstimatedGrossProfit);
        Assert.Equal("unknown", native.ProjectStatus);
        Assert.Null(native.CompletedDate);
        Assert.Equal(item.ChannelId, Assert.Single(native.ChannelIds));
        var content = native.Read();
        Assert.Contains("源端问题", content.Stages[1].Fields.Values);
        Assert.Empty(content.Stages[1].CompletedTasks);
        Assert.Empty(content.Quotes);
        Assert.Empty(content.FollowUps);
        Assert.Null(content.CompletedBy);
        Assert.Equal("directorySync", Assert.Single(content.Events).Type);
        Assert.False(SalesProjectRules.CanComplete(number, content, false));
    }

    [Fact]
    public void SimplifiedTypeCannotEnterSkippedStep()
    {
        foreach (var stage in new[] { "3影响选择", "4-2制定投标策略" })
            Assert.Contains(NativeProject.Progress(stage, true).Stage, SalesProjectRules.StagePath(true));
    }

    [Fact]
    public void RepeatDoesNotReplaceLocalEditsOrInventAnotherEvent()
    {
        var source = Source("2探寻需求");
        var detail = Detail();
        var baseline = NativeProject.Map(source, detail, [])!;
        var project = NativeProject.Create(source, detail, baseline, DateTimeOffset.UtcNow.AddDays(-2), source.RunId);
        project.OpportunityAmount = 123.45m;
        project.ContactIds = [Guid.NewGuid()];
        project.ContactNames = ["本地联系人"];
        var content = project.Read();
        content.CreateQuote();
        project.Write(content);
        Assert.Null(NativeProject.Merge(project, baseline, baseline, source, detail, Guid.NewGuid()));
        Assert.Single(project.Read().Events);
        Assert.Single(project.Read().Quotes);
        Assert.Equal("本地联系人", project.ContactNames.Single());
        Assert.Equal(123.45m, project.OpportunityAmount);
        Assert.NotNull(NativeProject.Merge(project, baseline, baseline with { Amount = 777m }, source, detail, Guid.NewGuid()));
        Assert.NotNull(NativeProject.Merge(project, baseline, baseline with { Stage = 4 }, source, detail, Guid.NewGuid()));
        Assert.Equal(1, project.Stage);
        Assert.Equal(123.45m, project.OpportunityAmount);
    }

    [Fact]
    public void SourceAmountChangesNeverClearOrInvalidateLocalEstimate()
    {
        var source = Source();
        source.OpportunityAmount = 100m;
        var detail = Detail();
        var baseline = NativeProject.Map(source, detail, [])!;
        var project = NativeProject.Create(source, detail, baseline, DateTimeOffset.UtcNow.AddDays(-1), source.RunId);
        Assert.Null(project.EstimatedGrossProfit);
        project.EstimatedGrossProfit = 25.03m;
        foreach (var amount in new decimal?[] { null, 25.02m })
        {
            var conflict = NativeProject.Merge(project, baseline, baseline with { Amount = amount }, source, detail, Guid.NewGuid());
            Assert.Contains("预估毛利", conflict);
            Assert.Equal(100m, project.OpportunityAmount);
            Assert.Equal(25.03m, project.EstimatedGrossProfit);
            Assert.Equal(1L, project.Version);
        }
        Assert.Null(NativeProject.Merge(project, baseline, baseline with { Amount = 25.03m }, source, detail, Guid.NewGuid()));
        Assert.Equal(25.03m, project.OpportunityAmount);
        Assert.Equal(25.03m, project.EstimatedGrossProfit);
        Assert.Equal(2L, project.Version);
    }

    [Fact]
    public void AppliesOnlySourceChangesAndPreservesUnrelatedLocalFields()
    {
        var source = Source();
        var detail = Detail();
        var baseline = NativeProject.Map(source, detail, [])!;
        var p = NativeProject.Create(source, detail, baseline, DateTimeOffset.UtcNow.AddDays(-1), source.RunId);
        p.Name = "本地改名";
        var next = baseline with { Amount = 100.03m };
        Assert.Null(NativeProject.Merge(p, baseline, next, source, detail, Guid.NewGuid()));
        Assert.Equal(100.03m, p.OpportunityAmount);
        Assert.Equal("本地改名", p.Name);
        Assert.Equal(2L, p.Version);
        Assert.Equal(2, p.Read().Events.Count);
    }
}
