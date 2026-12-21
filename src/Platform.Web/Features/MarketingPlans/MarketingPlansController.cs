using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Infrastructure.Database.Schemas;
using Platform.Web.Security;

namespace Platform.Web.Features.MarketingPlans;

[ApiController, Route("api/marketing-plans")]
[RequirePermission(PermissionCatalog.ProjectsAccess)]
[AutoValidateAntiforgeryToken, ApiAntiforgeryFailure]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed partial class MarketingPlansController(AppDbContext db, IAntiforgery antiforgery) : ControllerBase
{
    private readonly MarketingPlanService plans = new(db);
    private Guid ActorId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private BadRequestObjectResult InvalidPeriod() => BadRequest(new { message = "请选择有效的自然年、季度、月或周。" });
    private ConflictObjectResult Duplicate() => Conflict(new { message = "本周期已有计划，请刷新后编辑。" });
    private ConflictObjectResult Stale() => Conflict(new { message = "计划已更新，请刷新后重试。" });
    private ConflictObjectResult Closed() => Conflict(new { message = "计划已完结，仅支持查看。" });

    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] string kind, [FromQuery] string date, CancellationToken token)
    {
        if (MarketingPeriod.From(kind, date) is not { } period) return InvalidPeriod();
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var plan = await db.MarketingPlans.AsNoTracking().SingleOrDefaultAsync(
            p => p.UserId == ActorId && p.Kind == kind && p.Start == period.Start, token);
        var archive = plan?.ReadReview()?.Evidence;
        var details = archive != null ? archive.Plan with { ClosedAt = plan!.ClosedAt } :
            plan == null ? null : await plans.Details(plan, period.End, token);
        var parentAmount = archive != null ? archive.ParentAmount : await plans.ParentAmount(ActorId, period, token);
        await snapshot.CommitAsync(token);
        return Ok(new { requestToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken, plan = details, parentAmount });
    }

    [HttpGet("board/overview")]
    public async Task<IActionResult> BoardOverview([FromQuery] string date, [FromQuery] Guid? groupId, CancellationToken token)
    {
        // The whole parent year needs representable UTC boundaries, not just the selected week.
        if (date is not { Length: 10 } || MarketingPeriod.From("week", date) is not { } week || week.Start.Year is 1 or 9999)
            return InvalidPeriod();
        if (groupId == Guid.Empty || Request.Query.Any(p => p.Key is not ("date" or "groupId") ||
                p.Value.Count != 1 || string.IsNullOrWhiteSpace(p.Value[0])))
            return BadRequest(new { message = "请选择有效的看板范围。" });

        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var result = await new MarketingBoardService(db, ActorId).Overview(week, groupId, token);
        await snapshot.CommitAsync(token);
        return result == null ? Forbid() : Ok(result);
    }

    [HttpGet("board/details")]
    public async Task<IActionResult> BoardDetails([FromQuery] string kind, [FromQuery] string date, [FromQuery] string scope,
        [FromQuery] string dimension, [FromQuery] Guid? groupId, [FromQuery] Guid? memberId, CancellationToken token)
    {
        if (MarketingPeriod.From(kind, date) is not { } period) return InvalidPeriod();
        var validDimension = dimension is "opportunities" or "performance" ||
            (period.Kind == "week" && dimension is ("projects" or "breakthroughs" or "execution"));
        if (!validDimension || Request.Query.Any(p => p.Key is not ("kind" or "date" or "scope" or "dimension" or "groupId" or "memberId") ||
                p.Value.Count != 1 || string.IsNullOrWhiteSpace(p.Value[0])) ||
            MarketingBoardSelection.ForDetails(scope, groupId, memberId) is not { } selection)
            return BadRequest(new { message = "请选择有效的看板范围和指标。" });

        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var result = await new MarketingBoardService(db, ActorId).Details(period, selection, dimension, token);
        await snapshot.CommitAsync(token);
        return result == null ? Forbid() : Ok(result);
    }

    [HttpGet("entries")]
    public async Task<IActionResult> Entries(CancellationToken token)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var items = await plans.Entries(ActorId, token);
        await snapshot.CommitAsync(token);
        return Ok(new { requestToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken, items });
    }

    [HttpPost("entries")]
    public Task<IActionResult> CreateEntry(MarketingPlanEntryInput input, CancellationToken token) =>
        Save(input.Kind, input.Date, null, null, token);

    [HttpGet("options")]
    public async Task<IActionResult> Options([FromQuery] string type, CancellationToken token,
        [FromQuery, StringLength(200)] string? search = null, [FromQuery, Range(0, int.MaxValue)] int offset = 0)
    {
        if (type != "project" || Request.Query["type"].Count != 1 || search?.Contains('\0') == true)
            return BadRequest(new { message = "请检查候选类型和搜索词。" });
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var result = await plans.Options(search, offset, token);
        await snapshot.CommitAsync(token);
        return Ok(result);
    }

    [HttpGet("follow-up-targets")]
    public async Task<IActionResult> FollowUpTargets([FromQuery] string type, [FromQuery] string date, CancellationToken token,
        [FromQuery, StringLength(200)] string? search = null, [FromQuery, Range(1, 1000000)] int page = 1,
        [FromQuery] string kind = "week")
    {
        if (date is not { Length: 10 } || MarketingPeriod.From(kind, date) is not { } period) return InvalidPeriod();
        if (type is not ("project" or "customer") || (type == "project" && kind != "week") || search?.Contains('\0') == true ||
            Request.Query.Any(p => p.Key is not ("type" or "date" or "kind" or "search" or "page") || p.Value.Count != 1 ||
                (p.Key == "kind" && string.IsNullOrWhiteSpace(p.Value[0]))))
            return BadRequest(new { message = "请检查跟进类型、周期、搜索词和页码。" });

        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var result = await new MarketingFollowUpService(db, ActorId, period).List(type, search, page, token);
        await snapshot.CommitAsync(token);
        if (result == null) return Forbid();
        var requestToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken!;
        return Ok(new { requestToken, result.Planned, result.Items, result.Total, page });
    }

    [HttpPost]
    public Task<IActionResult> Create(MarketingPlanInput input, CancellationToken token) =>
        Save(input.Kind, input.Date, input, null, token);

    [HttpPut("{id:guid}")]
    public Task<IActionResult> Edit(Guid id, MarketingPlanInput input, CancellationToken token) =>
        Save(input.Kind, input.Date, input, id, token);

    private async Task<ObjectResult?> CheckHierarchy(MarketingPeriod period, bool creating, CancellationToken token)
    {
        if (period.Parent == null) return null;
        // One snapshot of at most four start dates. A shared start alone does not identify a level.
        var chain = period.Hierarchy().Reverse().ToArray();
        var starts = chain.Select(p => p.Start).Distinct().ToArray();
        var existing = await db.MarketingPlans.Where(p => p.UserId == ActorId && starts.Contains(p.Start))
            .Select(p => new MarketingPeriod(p.Kind, p.Start)).ToArrayAsync(token);
        if (creating && existing.Contains(period)) return Duplicate();
        foreach (var parent in chain)
            if (parent != period && !existing.Contains(parent)) return BadRequest(new { message = $"请先创建{parent.Label}。" });
        return null;
    }

    private async Task<IActionResult> Save(string kind, string date, MarketingPlanInput? input, Guid? id, CancellationToken token)
    {
        if (MarketingPeriod.From(kind, date) is not { } period) return InvalidPeriod();
        if (input == null && kind != "week") return BadRequest(new { message = "只有周计划可以创建待填写条目。" });
        if (id == null && period.Start > BusinessDate.Today) return BadRequest(new { message = "不能创建未来周期的计划。" });

        await using var transaction = await db.Database.BeginTransactionAsync(token);
        MarketingPlan plan;
        if (id is Guid planId)
        {
            if (input?.Version == null) return BadRequest(new { message = "请提交计划版本。" });
            var existing = await db.MarketingPlans.SingleOrDefaultAsync(p => p.Id == planId && p.UserId == ActorId, token);
            if (existing == null) return NotFound();
            if (existing.ClosedAt != null) return Closed();
            if (existing.Version != input.Version) return Stale();
            if (existing.Kind != input.Kind || existing.Start != period.Start)
                return BadRequest(new { message = "不能更改计划所属周期。" });
            if (BusinessDate.Today > period.End && BusinessDate.FromInstant(existing.CreatedAt) <= period.End)
                return Conflict(new { message = "本周期已结束，原计划已锁定，请前往完结复盘。" });
            PlanRevisionHistory.BeforeEdit(existing);
            plan = existing;
        }
        else
        {
            plan = new MarketingPlan { UserId = ActorId, Kind = period.Kind, Start = period.Start };
            db.MarketingPlans.Add(plan);
        }

        if (await CheckHierarchy(period, id == null, token) is { } error) return error;
        if (input != null)
        {
            if (await plans.SetTargets(plan, input, token) is { } message) return BadRequest(new { message });
            plan.Version++;
        }
        if (await SaveChanges(token) is { } conflict) return conflict;
        object result = input == null
            ? new MarketingPlanEntry(plan.Id, plan.Kind, plan.Start, period.End, plan.Version,
                plan.OpportunityCount, plan.OpportunityAmount, plan.PerformanceGoal, null, null)
            : await plans.Details(plan, period.End, token);
        await transaction.CommitAsync(token);
        return StatusCode(id == null ? StatusCodes.Status201Created : StatusCodes.Status200OK, result);
    }

    private async Task<ConflictObjectResult?> SaveChanges(CancellationToken token)
    {
        try
        {
            await db.SaveChangesAsync(token);
            return null;
        }
        catch (DbUpdateConcurrencyException)
        {
            return Stale();
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: MarketingPlanSchema.UniquePeriod })
        {
            return Duplicate();
        }
    }
}
