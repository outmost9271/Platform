using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.SalesProjects;

internal static class ProjectStageHistory
{
    // Keep the snapshot on the same event as its actor, timestamp and operation type.
    internal static void Record(this ProjectContent content, ProjectEvent entry, SalesProject? stageChange = null)
    {
        if (stageChange is { } project)
        {
            var date = project.CompletedDate ?? BusinessDate.FromInstant(entry.Type == "create" ? project.CreatedAt : entry.Time);
            entry = entry with { StageChange = new(date, project.Stage, project.ProjectType,
                [.. SalesProjectRules.StagePath(project.IsSimplified)], project.Stage == SalesProjectRules.ClosedStage ? project.Result : null) };
        }
        content.Events.Add(entry);
    }

    public static (int? Stage, int[]? Path, bool RolledBack, string? Result) At(SalesProject project, DateOnly start, DateOnly end)
    {
        var now = DateTimeOffset.UtcNow;
        var today = BusinessDate.FromInstant(now);
        var through = end < today ? end : today;
        var created = BusinessDate.FromInstant(project.CreatedAt);
        if (start > end || created > through || project.CreatedAt > now) return default;

        var events = project.Read().Events;
        var rolledBack = events.Any(e => e.Type == "rollback" && e.Time <= now && Date(e) >= start && Date(e) <= through);
        (int?, int[]?, bool, string?) unknown = (null, null, rolledBack, null);
        int[] CurrentPath() => [.. SalesProjectRules.StagePath(project.IsSimplified)];

        // Completion is final, including when registered after the period for an earlier business date.
        if (project.CompletedDate is { } completed && completed <= through)
        {
            if (completed < created || project.Stage != SalesProjectRules.ClosedStage || project.Result is not ("won" or "lost" or "invalid")) return unknown;
            var close = events.LastOrDefault(e => e.Type == "complete")?.StageChange;
            return (SalesProjectRules.ClosedStage, close?.Path ?? CurrentPath(), rolledBack, project.Result);
        }
        if (end >= today)
        {
            if (project.Stage != SalesProjectRules.ClosedStage) return (project.Stage, CurrentPath(), rolledBack, null);
            // The source can establish a final result without establishing when it happened.
            return project.SourceId != null && project.CompletedDate == null && SalesProjectRules.IsCompletionResult(project.Result)
                ? (project.Stage, CurrentPath(), rolledBack, project.Result) : unknown;
        }

        // Append order breaks ties even when several changes share the same timestamp. An old movement
        // without a snapshot invalidates any earlier stage; a plain basic edit is not a movement.
        var last = events.LastOrDefault(e => (e.StageChange != null || e.Type is "advance" or "rollback") && Date(e) <= through);
        if (last?.StageChange is { } change)
            return (change.Stage, change.Path, rolledBack, change.Result);

        // A sync timestamp or source modification date cannot reconstruct a missing local snapshot.
        if (project.SourceId != null) return unknown;

        // Before the first movement an old basic edit could have changed the path. Once the project
        // has moved the path is locked, but a later movement still obscures the earlier stage.
        if (last == null)
        {
            if (events.Any(e => e.Type == "basic" && Date(e) > through)) return unknown;
            var firstMove = events.FirstOrDefault(e => e.Type is "advance" or "rollback");
            if (events.Any(e => e.Type == "create") && (firstMove?.Type == "advance" || firstMove == null && project.Stage == 1))
                return (1, CurrentPath(), rolledBack, null);
            if (project.UpdatedAt < project.CreatedAt || BusinessDate.FromInstant(project.UpdatedAt) > through) return unknown;
        }
        if (project.Stage == SalesProjectRules.ClosedStage || events.Any(e => (e.Type is "advance" or "rollback") && Date(e) > through)) return unknown;
        return (project.Stage, CurrentPath(), rolledBack, null);
    }

    private static DateOnly Date(ProjectEvent entry) => entry.StageChange?.Date ?? BusinessDate.FromInstant(entry.Time);
}
