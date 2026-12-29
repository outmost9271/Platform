using System.Text.Json;
using System.Text.Json.Serialization;

namespace Platform.Web.Features.Performance;

// The roster and everyone's forms are published together. No partial group submissions.
public sealed class PerformanceCycle
{
    public Guid GroupId { get; set; }
    public DateOnly Month { get; set; }
    public int Version { get; set; } = 1;
    // A new plan invalidates result drafts from the previous plan, even after it is submitted again.
    public int StageVersion { get; private set; } = 1;
    public bool PlanFinal { get; private set; }
    public Guid LeaderId { get; set; }
    public Guid[] MemberIds { get; private set; } = [];
    public bool PlanSubmitted { get; private set; }
    public bool ResultSubmitted { get; private set; }
    [JsonIgnore] public string Content { get; private set; } = "[]";
    [JsonIgnore] public string? PublishedContent { get; private set; }

    internal PerformanceMember[] Read() => JsonSerializer.Deserialize<PerformanceMember[]>(Content, JsonSerializerOptions.Web)!;
    internal PerformanceMember[] ReadPublished() => JsonSerializer.Deserialize<PerformanceMember[]>(PublishedContent!, JsonSerializerOptions.Web)!;

    // Plans, membership and row order are immutable after the first result submission.
    internal bool HasResultChanges(PerformanceMember[] members, PerformanceMember[]? submitted = null) =>
        ResultSubmitted && Content != PublishedContent &&
        !members.SelectMany(m => m.Rows).SequenceEqual((submitted ?? ReadPublished()).SelectMany(m => m.Rows));

    internal void Store(PerformanceMember[] members)
    {
        MemberIds = [.. members.Select(m => m.Id)];
        Content = JsonSerializer.Serialize(members, JsonSerializerOptions.Web);
    }

    internal string? Submit(PerformanceMember[] members, bool result)
    {
        if (result && !PlanSubmitted) return "请先提交考核计划。";
        if (!result && (PlanSubmitted || PlanFinal)) return "当前计划已锁定，不能直接覆盖。";
        if (result && ResultSubmitted && !HasResultChanges(members)) return "考核结果没有变化，无需重新提交。";
        foreach (var member in members)
        {
            if (member.Rows.Length == 0) return $"{member.Name}：请添加考核项目。";
            if (member.Rows.Sum(r => r.Weight) != 100) return $"{member.Name}：权重合计必须为 100%。";
            foreach (var row in member.Rows)
            {
                if (row.Weight is null or <= 0 || string.IsNullOrWhiteSpace(row.Title) ||
                    string.IsNullOrWhiteSpace(row.Requirement) || string.IsNullOrWhiteSpace(row.Standard) ||
                    string.IsNullOrWhiteSpace(row.Source)) return $"{member.Name}：请填写完整的考核计划，各项权重应大于零。";
                if (!result)
                {
                    if (row != row.Plan()) return "提交计划前必须清空全部结果。";
                    continue;
                }
                if (string.IsNullOrWhiteSpace(row.Completion) || row.SelfScore == null || row.LeaderScore == null)
                    return $"{member.Name}：请补全「{row.Title}」的完成情况和两项得分。";
                if (row.SelfScore != row.LeaderScore) return $"{member.Name}：「{row.Title}」的自评得分与上级得分不一致。";
            }
        }
        PublishedContent = Content;
        Version++;
        if (result)
        {
            ResultSubmitted = true;
            PlanFinal = true;
        }
        else
        {
            PlanSubmitted = true;
            StageVersion = Version;
        }
        return null;
    }

    internal string? RevisePlan(bool clearResults)
    {
        if (!PlanSubmitted || PlanFinal) return "当前不能修订计划。首次提交结果后计划永久锁定。";
        if (!clearResults) return "修订计划前，请确认清空全组完成情况、自评得分和上级得分。";
        // Only a plan-only publication can enter revision. Restore it as the working copy without unpublishing it.
        Content = PublishedContent!;
        PlanSubmitted = false;
        StageVersion = ++Version;
        return null;
    }
}

internal sealed record PerformancePerson(Guid Id, string Name, string Position)
{
    internal PerformanceMember Start(PerformanceMember? previous) => new(Id, Name, Position,
        previous == null ? [] : [.. previous.Rows.Select(r => r.Plan() with { Id = Guid.CreateVersion7() })]);
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record PerformanceMember(Guid Id, string Name, string Position, PerformanceRow[] Rows)
{
    internal PerformanceMember WithoutResults() => this with { Rows = [.. Rows.Select(r => r.Plan())] };
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PerformanceRow(Guid Id, string Title, decimal? Weight, string Requirement, string Standard,
    string Source, string Completion, decimal? SelfScore, decimal? LeaderScore)
{
    internal PerformanceRow Plan() => this with { Completion = "", SelfScore = null, LeaderScore = null };

    internal static bool Valid(PerformanceRow[]? rows)
    {
        static bool Text(string? text, int limit = 4000) => text != null && text.Length <= limit && !text.Contains('\0');
        static bool Number(decimal? n) => n == null || n is >= 0 and <= 999999999.99m && decimal.Round(n.Value, 2) == n;
        return rows is { Length: <= 50 } && rows.All(r => r != null && r.Id != Guid.Empty && Text(r.Title, 200) &&
            Text(r.Requirement) && Text(r.Standard) && Text(r.Source) && Text(r.Completion) &&
            Number(r.Weight) && r.Weight is not > 100 && Number(r.SelfScore) && Number(r.LeaderScore)) &&
            rows.DistinctBy(r => r.Id).Count() == rows.Length;
    }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CreatePerformance(bool CopyPrevious);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SaveRoster(int Version, Guid[] MemberIds);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SavePerformance(int Version, PerformanceRow[] BaseRows, PerformanceRow[] Rows);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SubmitPerformance(int Version, string Stage);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RevisePerformancePlan(int Version, bool ClearResults);
