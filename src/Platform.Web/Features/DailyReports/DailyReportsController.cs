using System.Data;
using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.Customers;
using Platform.Web.Infrastructure.Database.Schemas;
using Platform.Web.Security;

namespace Platform.Web.Features.DailyReports;

[ApiController, Route("api/daily-reports"), RequireUser]
[AutoValidateAntiforgeryToken, ApiAntiforgeryFailure]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class DailyReportsController(AppDbContext db, IAntiforgery antiforgery) : ControllerBase
{
    private Guid ActorId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private BadRequestObjectResult InvalidDate() => BadRequest(new { message = "请选择不晚于今天的有效日期（按北京时间计算）。" });
    private ConflictObjectResult Stale() => Conflict(new { message = "日报已更新，请刷新后重试。" });

    private static object Model(DailyReport report) => new
    {
        report.Version, report.OtherWork, report.Review, report.Tomorrow,
        submittedAt = report.SubmittedAt?.ToString("O"), updatedAt = report.UpdatedAt.ToString("O")
    };

    private async Task<DailyReportFollowUp[]> VisibleFollowUps(DailyReportFollowUp[] items, CancellationToken token)
    {
        if (items.Length == 0 || (await db.GetCustomerReadAccess(ActorId, token)).Channels) return items;
        return [.. items.Select(item => item with { Channels = [] })];
    }

    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] string date, [FromQuery] Guid? userId, CancellationToken token,
        [FromQuery] bool editing = false)
    {
        var today = BusinessDate.Today;
        if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day) ||
            day == DateOnly.MinValue || day > today) return InvalidDate();
        if (Request.Query.Any(p => p.Value.Count != 1 || string.IsNullOrWhiteSpace(p.Value[0]))) return BadRequest();

        var selfId = ActorId;
        var selected = userId ?? selfId;
        var self = selected == selfId;
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var published = db.DailyReports.AsNoTracking().Where(r => r.SubmittedAt != null);
        var ids = published.Select(r => r.UserId).Union(db.Users.Where(u => u.Id == selfId).Select(u => u.Id));
        // A deleted account still has a public byline. Never use a draft, even for the fallback name.
        var users = await (from id in ids
                           join user in db.Users on id equals user.Id into accounts
                           from account in accounts.DefaultIfEmpty()
                           orderby id == selfId descending, account!.RealName, id
                           select new
                           {
                               id,
                               name = account == null
                                   ? published.Where(r => r.UserId == id).OrderByDescending(r => r.UpdatedAt)
                                       .ThenByDescending(r => r.Id).Select(r => r.UserName).FirstOrDefault()
                                   : string.IsNullOrWhiteSpace(account.RealName) ? account.UserName : account.RealName
                           }).ToArrayAsync(token);
        if (!self && !users.Any(u => u.id == selected)) return NotFound();

        var visible = (self ? db.DailyReports.AsNoTracking() : published).Where(r => r.UserId == selected);
        var days = await visible.OrderBy(r => r.Date).Select(r => new { r.Date, submitted = r.SubmittedAt != null }).ToArrayAsync(token);
        var report = await visible.SingleOrDefaultAsync(r => r.Date == day, token);
        var canEdit = self && (report?.CanEdit(today) ?? true);
        var items = canEdit && (report?.SubmittedAt == null || editing)
            ? await DailyReportSources.LoadAsync(db, selfId, day, token)
            : report?.ReadFollowUps() ?? [];
        var followUps = await VisibleFollowUps(items, token);
        await snapshot.CommitAsync(token);
        return Ok(new
        {
            today, date = day, selfId, userId = selected, users, days, report = report == null ? null : Model(report),
            followUps, canEdit, requestToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken
        });
    }

    [HttpPut]
    public async Task<IActionResult> Save(DailyReportInput input, CancellationToken token)
    {
        var selfId = ActorId;
        if (input.UserId != selfId) return StatusCode(StatusCodes.Status403Forbidden, new { message = "只能保存本人的日报。" });
        // PostgreSQL timestamps and the immediate response must represent the same instant.
        var now = DateTimeOffset.FromUnixTimeMilliseconds(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        var today = BusinessDate.FromInstant(now);
        if (input.Date == DateOnly.MinValue || input.Date > today) return InvalidDate();
        if (input.Version < 0) return BadRequest(new { message = "请提交有效的日报版本。" });
        foreach (var text in new[] { input.OtherWork, input.Review, input.Tomorrow })
        {
            if (text is { Length: > DailyReport.MaxTextLength })
                return BadRequest(new { message = $"其他工作、当日复盘和明日目标各最多 {DailyReport.MaxTextLength} 字。" });
            if (text?.Contains('\0') == true) return BadRequest(new { message = "日报内容不能包含空字符。" });
        }
        if (input.Submit && (string.IsNullOrWhiteSpace(input.Review) || string.IsNullOrWhiteSpace(input.Tomorrow)))
            return BadRequest(new { message = "提交前请填写当日复盘和明日目标。" });

        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var report = await db.DailyReports.SingleOrDefaultAsync(r => r.UserId == selfId && r.Date == input.Date, token);
        if ((report?.Version ?? 0) != input.Version) return Stale();
        if (report == null)
        {
            report = new DailyReport { UserId = selfId, Date = input.Date };
            db.DailyReports.Add(report);
        }
        else
        {
            if (!report.CanEdit(today))
                return Conflict(new { message = "日报仅可在首次提交当天和次日修改（按北京时间计算），现已超过修改期限。" });
            if (report.SubmittedAt != null && !input.Submit)
                return Conflict(new { message = "已提交的日报不能退回草稿。" });
            report.Version++;
        }

        var actor = await db.Users.FindAsync([selfId], token);
        if (actor == null) return Unauthorized();
        report.UserName = string.IsNullOrWhiteSpace(actor.RealName) ? actor.UserName! : actor.RealName;
        report.UpdatedAt = now;
        report.OtherWork = Text(input.OtherWork);
        report.Review = Text(input.Review);
        report.Tomorrow = Text(input.Tomorrow);
        DailyReportFollowUp[] followUps = [];
        if (input.Submit)
        {
            report.SubmittedAt ??= now;
            var items = await DailyReportSources.LoadAsync(db, selfId, input.Date, token);
            report.SetFollowUps(items);
            followUps = await VisibleFollowUps(items, token);
        }

        try
        {
            await db.SaveChangesAsync(token);
            await snapshot.CommitAsync(token);
        }
        catch (DbUpdateConcurrencyException)
        {
            return Stale();
        }
        catch (Exception error) when (error.GetBaseException() is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: DailyReportSchema.UniqueDay } or
               PostgresException { SqlState: PostgresErrorCodes.SerializationFailure or PostgresErrorCodes.DeadlockDetected })
        {
            return Stale();
        }
        return Ok(new { report = Model(report), canEdit = report.CanEdit(today), followUps, today });

        string Text(string? text) => (input.Submit ? text?.Trim() : text) ?? "";
    }
}
