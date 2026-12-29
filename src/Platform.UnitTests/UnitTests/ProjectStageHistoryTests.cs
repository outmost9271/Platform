using System;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Shared;
using Xunit;

namespace Platform.UnitTests.UnitTests;

public sealed class ProjectStageHistoryTests
{
    private static readonly DateOnly Start = new(2024, 1, 1);
    private static readonly DateTimeOffset Midnight = new(2023, 12, 31, 16, 0, 0, TimeSpan.Zero);

    private static SalesProject NewProject() => new() { CreatedAt = Midnight, ProjectType = "initialContact" };
    private static ProjectEvent Entry(DateTimeOffset time, string type) => new(time, Guid.Empty, "销售", type, "不含阶段或结果");

    [Theory]
    [InlineData("initialContact")]
    [InlineData("other")]
    public void CreationAndTypeEditsFreezeThePathAtBeijingDayBoundaries(string standardType)
    {
        var project = NewProject();
        project.ProjectType = standardType;
        var content = new ProjectContent();
        content.Record(Entry(Midnight, "create"), project);
        project.ProjectType = "renewal";
        content.Record(Entry(Midnight.AddDays(1), "basic"), project);
        content.Record(Entry(Midnight.AddDays(2).AddTicks(-1), "basic"));
        project.ProjectType = "under100k";
        content.Record(Entry(Midnight.AddDays(2), "basic"), project);
        project.Stage = 4;
        content.Record(Entry(Midnight.AddDays(3), "advance"), project);
        project.Write(content);
        project.AppendEvent(Entry(Midnight.AddDays(4), "analysis"));
        project.Write(project.Read());

        var events = project.Read().Events;
        Assert.Equal(standardType, events[0].StageChange!.ProjectType);
        Assert.Equal("renewal", events[1].StageChange!.ProjectType);
        Assert.Null(events[2].StageChange);
        Assert.Equal("under100k", events[3].StageChange!.ProjectType);
        Assert.Null(events[5].StageChange);
        var before = ProjectStageHistory.At(project, Start.AddDays(-7), Start.AddDays(-1));
        Assert.Null(before.Stage);
        Assert.Null(before.Path);
        var first = ProjectStageHistory.At(project, Start, Start);
        Assert.Equal(1, first.Stage);
        Assert.Equal([1, 2, 3, 4, 5, 6], Assert.IsType<int[]>(first.Path));
        var edited = ProjectStageHistory.At(project, Start, Start.AddDays(1));
        Assert.Equal(1, edited.Stage);
        Assert.Equal([1, 4, 6], Assert.IsType<int[]>(edited.Path));
        var advanced = ProjectStageHistory.At(project, Start.AddDays(3), Start.AddDays(3));
        Assert.Equal(4, advanced.Stage);
        Assert.Equal([1, 4, 6], Assert.IsType<int[]>(advanced.Path));
        Assert.Null(advanced.Result);
    }

    [Fact]
    public void RollbackIsIndependentOfTheFinalStageAndUsesInclusivePeriodBounds()
    {
        var project = NewProject();
        var content = new ProjectContent();
        content.Record(Entry(Midnight, "create"), project);
        project.Stage = 2;
        content.Record(Entry(Midnight.AddDays(1).AddTicks(-1), "advance"), project);
        project.Stage = 3;
        content.Record(Entry(Midnight.AddDays(1), "advance"), project);
        project.Stage = 1;
        content.Record(Entry(Midnight.AddDays(1), "rollback"), project);
        project.Stage = 2;
        content.Record(Entry(Midnight.AddDays(2).AddTicks(-1), "advance"), project);
        project.Stage = 1;
        content.Record(Entry(Midnight.AddDays(3), "rollback"), project);
        project.Write(content);

        var before = ProjectStageHistory.At(project, Start, Start);
        Assert.Equal(2, before.Stage);
        Assert.False(before.RolledBack);
        var recovered = ProjectStageHistory.At(project, Start.AddDays(1), Start.AddDays(1));
        Assert.Equal(2, recovered.Stage);
        Assert.True(recovered.RolledBack);
        var between = ProjectStageHistory.At(project, Start.AddDays(2), Start.AddDays(2));
        Assert.Equal(2, between.Stage);
        Assert.False(between.RolledBack);
        var rolled = ProjectStageHistory.At(project, Start.AddDays(2), Start.AddDays(3));
        Assert.Equal(1, rolled.Stage);
        Assert.True(rolled.RolledBack);
    }

    [Fact]
    public void ClosingDraftRemainsOpenInCurrentAndHistoricalSnapshotsUntilConfirmation()
    {
        var project = NewProject();
        project.ProjectType = "renewal";
        var content = new ProjectContent();
        content.Record(Entry(Midnight, "create"), project);
        project.Stage = 4;
        content.Record(Entry(Midnight.AddDays(1), "advance"), project);
        project.Stage = 6;
        content.Record(Entry(Midnight.AddDays(2), "advance"), project);
        content.Stages[6] = new() { Fields = new() { ["项目结果"] = "lost" } };
        content.Record(Entry(Midnight.AddDays(2), "stage"));
        project.Write(content);

        var current = ProjectStageHistory.At(project, Start, BusinessDate.Today);
        Assert.Equal(6, current.Stage);
        Assert.Null(current.Result);
        Assert.Null(project.Read().Events[^2].StageChange!.Result);
        project.Stage = 7;
        project.Result = "lost";
        project.CompletedDate = Start.AddDays(3);
        content.Record(Entry(Midnight.AddDays(3), "complete"), project);
        project.Write(content);

        var closing = ProjectStageHistory.At(project, Start, Start.AddDays(2));
        Assert.Equal(6, closing.Stage);
        Assert.Equal([1, 4, 6], Assert.IsType<int[]>(closing.Path));
        Assert.Null(closing.Result);
        var closed = ProjectStageHistory.At(project, Start, Start.AddDays(3));
        Assert.Equal(7, closed.Stage);
        Assert.Equal("lost", closed.Result);
    }

    [Theory]
    [InlineData("won")]
    [InlineData("lost")]
    [InlineData("invalid")]
    public void BackdatedCompletionIsFinalFromTheBusinessDateEvenBeforeTheLastAdvance(string result)
    {
        var project = NewProject();
        project.ProjectType = "renewal";
        var content = new ProjectContent();
        content.Record(Entry(Midnight, "create"), project);
        project.Stage = 4;
        content.Record(Entry(Midnight.AddDays(3), "advance"), project);
        project.Stage = 6;
        content.Record(Entry(Midnight.AddDays(4), "advance"), project);
        project.Stage = 7;
        project.Result = result;
        project.CompletedDate = Start.AddDays(2);
        content.Record(Entry(Midnight.AddDays(5), "complete"), project);
        project.Write(content);

        var completion = project.Read().Events[^1].StageChange!;
        Assert.Equal(Start.AddDays(2), completion.Date);
        Assert.Equal(7, completion.Stage);
        Assert.Equal(result, completion.Result);
        var before = ProjectStageHistory.At(project, Start, Start.AddDays(1));
        Assert.Equal(1, before.Stage);
        Assert.Null(before.Result);
        var closed = ProjectStageHistory.At(project, Start, Start.AddDays(2));
        Assert.Equal(7, closed.Stage);
        Assert.Equal([1, 4, 6], Assert.IsType<int[]>(closed.Path));
        Assert.Equal(result, closed.Result);
        Assert.Equal(7, ProjectStageHistory.At(project, Start.AddDays(3), Start.AddDays(4)).Stage);
    }

    [Theory]
    [InlineData("won")]
    [InlineData("lost")]
    [InlineData("invalid")]
    public void UndatedSourceCompletionIsKnownNowButNotBackdatedToTheSync(string result)
    {
        var project = NewProject();
        project.SourceId = "source-1";
        project.Stage = 7;
        project.Result = result;
        project.UpdatedAt = Midnight.AddDays(1);
        project.Write(new() { Events = [Entry(project.UpdatedAt, "directorySync")] });

        var current = ProjectStageHistory.At(project, Start, BusinessDate.Today);
        Assert.Equal(7, current.Stage);
        Assert.Equal(result, current.Result);
        Assert.Equal([1, 2, 3, 4, 5, 6], Assert.IsType<int[]>(current.Path));
        var past = ProjectStageHistory.At(project, Start, Start.AddDays(2));
        Assert.Null(past.Stage);
        Assert.Null(past.Result);
        Assert.Null(project.CompletedDate);
        Assert.Null(Assert.Single(project.Read().Events).StageChange);
    }

    [Fact]
    public void ImportedClosingStageHasNoInferredHistoryBeforeTheFirstLocalSnapshot()
    {
        var project = NewProject();
        project.SourceId = "source-2";
        project.Stage = 6;
        project.UpdatedAt = Midnight.AddDays(1);
        var content = new ProjectContent { Events = [Entry(project.UpdatedAt, "directorySync")] };
        project.Write(content);
        Assert.Equal(6, ProjectStageHistory.At(project, Start, BusinessDate.Today).Stage);
        Assert.Null(ProjectStageHistory.At(project, Start, Start.AddDays(2)).Stage);

        project.Stage = 1;
        content.Record(Entry(Midnight.AddDays(3), "rollback"), project);
        project.Write(content);
        var rolled = ProjectStageHistory.At(project, Start, Start.AddDays(3));
        Assert.Equal(1, rolled.Stage);
        Assert.True(rolled.RolledBack);
    }

    [Fact]
    public void MissingHistoryNeverBackfillsALaterStageButCurrentAndRegisteredCompletionAreKnown()
    {
        var project = NewProject();
        project.Stage = 3;
        project.UpdatedAt = Midnight.AddDays(20);
        var unknown = ProjectStageHistory.At(project, Start, Start.AddDays(3));
        Assert.Null(unknown.Stage);
        Assert.Null(unknown.Path);
        Assert.Null(unknown.Result);
        var today = BusinessDate.Today;
        project.Write(new() { Events = [Entry(BusinessDate.StartUtc(today.AddDays(2)), "rollback")] });
        var future = ProjectStageHistory.At(project, today.AddDays(1), today.AddDays(7));
        Assert.Equal(3, future.Stage);
        Assert.Equal([1, 2, 3, 4, 5, 6], Assert.IsType<int[]>(future.Path));
        Assert.False(future.RolledBack);

        project.Write(new());
        project.Stage = 7;
        project.CompletedDate = Start.AddDays(8);
        project.Result = "lost";
        Assert.Null(ProjectStageHistory.At(project, Start, Start.AddDays(7)).Stage);
        var closed = ProjectStageHistory.At(project, Start, Start.AddDays(8));
        Assert.Equal(7, closed.Stage);
        Assert.Equal("lost", closed.Result);
    }

    [Fact]
    public void OldEventsCanProveStabilityOrRollbackButTheirDescriptionsCannotReconstructStages()
    {
        var project = NewProject();
        project.UpdatedAt = Midnight.AddDays(10);
        var content = new ProjectContent { Events = [Entry(Midnight, "create")] };
        project.Write(content);
        Assert.Equal(1, ProjectStageHistory.At(project, Start, Start).Stage);
        content.Events.Add(Entry(Midnight.AddDays(1), "basic"));
        project.Write(content);
        Assert.Null(ProjectStageHistory.At(project, Start, Start).Path);

        content.Events.Add(Entry(Midnight.AddDays(2), "advance"));
        content.Events.Add(Entry(Midnight.AddDays(3), "rollback") with { Description = "阶段回退：引导采购 → 推动立项" });
        content.Events.Add(Entry(Midnight.AddDays(4), "advance"));
        content.Events.Add(Entry(Midnight.AddDays(10), "followUp"));
        project.Stage = 2;
        project.Write(content);
        Assert.Equal(1, ProjectStageHistory.At(project, Start, Start.AddDays(1)).Stage);
        var ambiguous = ProjectStageHistory.At(project, Start, Start.AddDays(3));
        Assert.Null(ambiguous.Stage);
        Assert.Null(ambiguous.Path);
        Assert.True(ambiguous.RolledBack);
        var stable = ProjectStageHistory.At(project, Start.AddDays(4), Start.AddDays(5));
        Assert.Equal(2, stable.Stage);
        Assert.False(stable.RolledBack);

        project.Stage = 3;
        content.Record(Entry(Midnight.AddDays(11), "advance"), project);
        project.Write(content);
        Assert.Null(ProjectStageHistory.At(project, Start, Start.AddDays(5)).Stage);
        Assert.Equal(3, ProjectStageHistory.At(project, Start, Start.AddDays(11)).Stage);
    }
}
