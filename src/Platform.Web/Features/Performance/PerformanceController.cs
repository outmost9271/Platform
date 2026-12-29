using System.Data;
using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Security;

namespace Platform.Web.Features.Performance;

[ApiController, Route("api/performance"), RequirePermission(PermissionCatalog.PerformanceAccess)]
[AutoValidateAntiforgeryToken, ApiAntiforgeryFailure]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class PerformanceController(AppDbContext db, IAntiforgery antiforgery) : ControllerBase
{
    private Guid Actor => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private static bool Parse(string month, out DateOnly date) => DateOnly.TryParseExact(month + "-01", "yyyy-MM-dd",
        CultureInfo.InvariantCulture, DateTimeStyles.None, out date) && date != DateOnly.MinValue;
    private ObjectResult Denied() => StatusCode(403, new { message = "无权查看或修改该绩效记录。" });
    private ConflictObjectResult Stale() => Conflict(new { message = "考核内容已更新，请核对最新内容后再操作。" });
    private BadRequestObjectResult Invalid(string message) => BadRequest(new { message });

    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] string month, [FromQuery] Guid? groupId, CancellationToken token,
        [FromQuery] string view = "team")
    {
        if (!Parse(month, out var date) || view is not ("team" or "review") ||
            Request.Query.Any(p => p.Value.Count != 1 || string.IsNullOrWhiteSpace(p.Value[0])))
            return Invalid("请选择有效的考核月份和查看范围。");
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var response = await Workspace(date, groupId, view == "review", token);
        await snapshot.CommitAsync(token);
        return response;
    }

    private async Task<PerformancePerson[]> Candidates(PerformanceGroup group, CancellationToken token)
    {
        Guid[] ids = [group.LeaderId, .. group.MemberIds];
        var people = await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id) && !u.IsDisabled && u.EmailConfirmed)
            .Select(u => new PerformancePerson(u.Id, string.IsNullOrWhiteSpace(u.RealName) ? u.UserName! : u.RealName, u.Position))
            .ToDictionaryAsync(p => p.Id, token);
        return [.. ids.Where(people.ContainsKey).Select(id => people[id])];
    }

    private async Task<IActionResult> Workspace(DateOnly date, Guid? groupId, bool review, CancellationToken token)
    {
        var selfId = Actor;
        var former = db.PerformanceCycles.Where(c => c.MemberIds.Contains(selfId)).Select(c => c.GroupId);
        var allowed = await db.PerformanceGroups.AsNoTracking()
            .Where(g => g.LeaderId == selfId || g.MemberIds.Contains(selfId) || g.ReviewerIds.Contains(selfId) || former.Contains(g.Id))
            .OrderBy(g => g.Name).ToArrayAsync(token);
        var team = allowed.Where(g => !g.ReviewerIds.Contains(selfId)).ToArray();
        var reviewers = allowed.Where(g => g.ReviewerIds.Contains(selfId)).ToArray();
        var scope = review ? reviewers : team;
        var group = groupId == null ? scope.FirstOrDefault() : scope.FirstOrDefault(g => g.Id == groupId);
        if (groupId != null && group == null) return Denied();
        var isLeader = group != null && group.LeaderId == selfId;
        var canEdit = isLeader;
        object? cycle = null;
        PerformancePerson[] candidates = [];
        if (group != null)
        {
            var data = await db.PerformanceCycles.AsNoTracking().SingleOrDefaultAsync(c => c.GroupId == group.Id &&
                c.Month == date && (!review || c.PublishedContent != null) && (review || isLeader || c.MemberIds.Contains(selfId)), token);
            if (isLeader && (data == null || data.StageVersion == 1)) candidates = await Candidates(group, token);
            if (data != null)
            {
                canEdit = isLeader || (!review && group.MemberIds.Contains(selfId));
                var members = review ? data.ReadPublished() : data.Read();
                if (!review && !canEdit) members = [.. members.Where(m => m.Id == selfId)];
                var revisingPlan = !review && !data.PlanSubmitted && data.PublishedContent != null;
                var submitted = canEdit && (revisingPlan || data.ResultSubmitted)
                    ? (data.Content == data.PublishedContent ? members : data.ReadPublished()) : null;
                var restoreRows = submitted?.Where(m => isLeader || m.Id == selfId).ToDictionary(m => m.Id, m => m.Rows);
                cycle = new
                {
                    version = canEdit ? data.Version : 0, data.LeaderId, planSubmitted = review || data.PlanSubmitted,
                    data.ResultSubmitted, canRevisePlan = isLeader && data.PlanSubmitted && !data.PlanFinal,
                    revisingPlan, resultChanged = canEdit && data.HasResultChanges(members, submitted),
                    members = members.Select(m => new
                    {
                        m.Id, m.Name, m.Position, m.Rows, lastSubmittedRows = restoreRows?.GetValueOrDefault(m.Id)
                    })
                };
            }
        }
        return Ok(new
        {
            selfId, requestToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken,
            teamGroups = team.Select(g => new { g.Id, g.Name }), reviewGroups = reviewers.Select(g => new { g.Id, g.Name }),
            groupId = group?.Id, isLeader, canEdit, candidates, cycle
        });
    }

    [HttpPost("{groupId:guid}/{month}/create")]
    public Task<IActionResult> Create(Guid groupId, string month, CreatePerformance input, CancellationToken token) =>
        Change(groupId, month, token, input);

    [HttpPut("{groupId:guid}/{month}/roster")]
    public Task<IActionResult> Roster(Guid groupId, string month, SaveRoster input, CancellationToken token) =>
        Change(groupId, month, token, input);

    [HttpPut("{groupId:guid}/{month}/members/{userId:guid}")]
    public Task<IActionResult> Save(Guid groupId, string month, Guid userId, SavePerformance input, CancellationToken token) =>
        Change(groupId, month, token, input, userId);

    [HttpPost("{groupId:guid}/{month}/submit")]
    public Task<IActionResult> Submit(Guid groupId, string month, SubmitPerformance input, CancellationToken token) =>
        Change(groupId, month, token, input);

    [HttpPost("{groupId:guid}/{month}/revise-plan")]
    public Task<IActionResult> RevisePlan(Guid groupId, string month, RevisePerformancePlan input, CancellationToken token) =>
        Change(groupId, month, token, input);

    private async Task<IActionResult> Change(Guid groupId, string month, CancellationToken token, object input, Guid? userId = null)
    {
        if (!Parse(month, out var date)) return Invalid("请选择有效的考核月份。");
        var selfId = Actor;
        await using var transaction = await db.Database.BeginTransactionAsync(token);
        // Serialize this group's writes with roster changes, including concurrent creation of the first month.
        var group = await db.PerformanceGroups.FromSql($"""SELECT * FROM "PerformanceGroups" WHERE "Id" = {groupId} FOR UPDATE""")
            .AsNoTracking().SingleOrDefaultAsync(token);
        if (group == null) return Denied();
        var leader = group.LeaderId == selfId;
        if (!leader && (userId != selfId || !group.MemberIds.Contains(selfId))) return Denied();
        var cycle = await db.PerformanceCycles.FindAsync([groupId, date], token);
        if (input is CreatePerformance create)
        {
            if (cycle != null) return Stale();
            var people = await Candidates(group, token);
            if (!people.Any(p => p.Id == selfId)) return Denied();
            PerformanceMember[] previous = [];
            if (create.CopyPrevious)
            {
                var last = await db.PerformanceCycles.FindAsync([groupId, date.AddMonths(-1)], token);
                if (last == null) return Invalid("上月没有可复制的考核计划。");
                previous = last.Read();
            }
            cycle = new PerformanceCycle { GroupId = groupId, Month = date, LeaderId = selfId };
            cycle.Store([.. people.Select(p => p.Start(previous.FirstOrDefault(m => m.Id == p.Id)))]);
            db.PerformanceCycles.Add(cycle);
        }
        else
        {
            if (cycle == null) return Stale();
            var members = cycle.Read();
            switch (input)
            {
                case SaveRoster roster:
                    if (roster.Version != cycle.Version) return Stale();
                    if (cycle.StageVersion != 1) return Invalid("首次提交计划后不能调整当月名单。");
                    var people = await Candidates(group, token);
                    var ids = roster.MemberIds;
                    if (ids == null || !ids.Contains(selfId) || ids.Distinct().Count() != ids.Length ||
                        ids.Except(people.Select(p => p.Id)).Any()) return Invalid("请选择组内成员，并保留组长。");
                    cycle.LeaderId = selfId;
                    cycle.Store([.. people.Where(p => ids.Contains(p.Id)).Select(p => members.FirstOrDefault(m => m.Id == p.Id) ?? p.Start(null))]);
                    cycle.Version++;
                    break;
                case SavePerformance save:
                    var index = Array.FindIndex(members, m => m.Id == userId);
                    if (index < 0) return Denied();
                    if (save.Version < cycle.StageVersion)
                        return Conflict(new { code = "stage_changed", message = "考核阶段已变更，旧页面的输入不能保存，请重新核对。" });
                    if (save.Version > cycle.Version) return Stale();
                    if (!PerformanceRow.Valid(save.BaseRows) || !PerformanceRow.Valid(save.Rows))
                        return Invalid("每人最多 50 项，项目名称最多 200 字，其余文本各 4000 字；权重为 0 至 100，得分为非负数，最多两位小数。");
                    var current = members[index].Rows;
                    if (save.Version == cycle.Version && !current.SequenceEqual(save.BaseRows)) return Stale();
                    var merged = PerformanceEdits.Merge(current, save.BaseRows, save.Rows);
                    if (merged == null) return Conflict(new { message = "同一字段或项目已被修改，请核对最新内容后再保存。" });
                    if (!leader && PerformanceEdits.ChangedLeaderScores(current, merged)) return Denied();
                    if (!cycle.PlanSubmitted && merged.Any(r => r != r.Plan())) return Invalid("提交计划后才能填写考核结果。");
                    if (cycle.PlanSubmitted && !current.Select(r => r.Plan()).SequenceEqual(merged.Select(r => r.Plan())))
                        return Invalid("计划已提交，不能直接修改计划。");
                    members[index] = members[index] with { Rows = merged };
                    cycle.Store(members);
                    cycle.Version++;
                    break;
                case RevisePerformancePlan revision:
                    if (revision.Version != cycle.Version) return Stale();
                    if (cycle.RevisePlan(revision.ClearResults) is { } reason) return Invalid(reason);
                    break;
                case SubmitPerformance publish:
                    if (publish.Version != cycle.Version) return Stale();
                    if (publish.Stage is not ("plan" or "result")) return Invalid("请选择提交计划或结果。");
                    if (cycle.Submit(members, publish.Stage == "result") is { } error) return Invalid(error);
                    break;
                default: throw new ArgumentOutOfRangeException(nameof(input));
            }
        }
        await db.SaveChangesAsync(token);
        var response = await Workspace(date, groupId, false, token);
        await transaction.CommitAsync(token);
        return response;
    }
}
