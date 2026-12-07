using Platform.Web.Middlewares;
using Platform.Web.Models.Request.Reports;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Platform.Web.Controllers;

[ApiController]
[Route("api/reports")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[AutoValidateAntiforgeryToken]
[ApiAntiforgeryFailure]
public sealed class ReportsController(
    AppDbContext context, UserManager<UserInfo> users, IAntiforgery antiforgery) : ControllerBase
{
    private const string FollowUp = "跟进内容将在相关业务模块接入后自动引用。";

    // Reports use the organization's China calendar regardless of server or browser time zone.
    private static DateOnly Today => DateOnly.FromDateTime(DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(8)).DateTime);

    [HttpGet]
    public async Task<ReportsWorkspaceModel> List(CancellationToken token)
    {
        var today = Today;
        var user = await users.GetUserAsync(User);
        if (user is null || user.IsDisabled || user.Role is not (Role.User or Role.Admin))
            return new(today, null, null, FollowUp, [], []);

        var reports = await context.DailyReports.AsNoTracking().Include(report => report.Author)
            .Where(report => report.Date <= today)
            .OrderByDescending(report => report.Date).ThenBy(report => report.UserId)
            .ToArrayAsync(token);
        var weeklyReports = await context.WeeklyReports.AsNoTracking().Include(report => report.Author)
            .Where(report => report.WeekStart <= today)
            .OrderByDescending(report => report.WeekStart).ThenBy(report => report.UserId)
            .ToArrayAsync(token);
        return new(today, user.Id, antiforgery.GetAndStoreTokens(HttpContext).RequestToken, FollowUp,
            reports.Select(DailyReportModel.FromReport).ToArray(),
            weeklyReports.Select(WeeklyReportModel.FromReport).ToArray());
    }

    [HttpGet("calendar")]
    [RequireUser]
    public async Task<Platform.Web.Services.Reports.ReportCalendarSnapshot> Calendar(
        [FromServices] Platform.Web.Services.Reports.ReportCalendarService calendar, CancellationToken token,
        [FromQuery, System.ComponentModel.DataAnnotations.Range(2020, 2100)] int? year = null) =>
        await calendar.GetAsync((await users.GetUserAsync(User))!, token, year);

    [HttpPost("daily")]
    [RequireUser]
    [ProducesResponseType<DailyReportModel>(StatusCodes.Status201Created)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SubmitDaily(SubmitDailyReportModel model, CancellationToken token)
    {
        var todayGoal = model.TodayGoal?.Trim() ?? string.Empty;
        var tomorrowGoal = model.TomorrowGoal?.Trim() ?? string.Empty;
        if (model.Date == default || model.Date > Today || tomorrowGoal.Length == 0)
            return BadRequest(new RequestResponse("Select a valid report date and enter a goal for tomorrow."));

        var user = (await users.GetUserAsync(User))!;
        if (model.SourceDate is { } source && (source >= model.Date || !await context.DailyReports
            .AnyAsync(r => r.UserId == user.Id && r.Date == source, token)))
            return BadRequest(new RequestResponse("Select a valid earlier daily report source."));
        var report = new DailyReport
        {
            UserId = user.Id, Author = user, Date = model.Date, TodayGoal = todayGoal, TomorrowGoal = tomorrowGoal,
            SourceDate = model.SourceDate
        };
        context.DailyReports.Add(report);
        try
        {
            await context.SaveChangesAsync(token);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "PK_DailyReports" })
        {
            return Conflict(new RequestResponse("A daily report already exists for that date.", StatusCodes.Status409Conflict));
        }

        return StatusCode(StatusCodes.Status201Created, DailyReportModel.FromReport(report));
    }

    [HttpPut("daily/{authorId:guid}/{date}")]
    [RequireUser]
    [ProducesResponseType<DailyReportModel>(StatusCodes.Status200OK)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> EditDaily(Guid authorId, DateOnly date, EditDailyReportModel model,
        CancellationToken token)
    {
        var user = (await users.GetUserAsync(User))!;
        if (user.Id != authorId) return NotReportAuthor();

        var todayGoal = model.TodayGoal?.Trim() ?? string.Empty;
        var tomorrowGoal = model.TomorrowGoal?.Trim() ?? string.Empty;
        if (tomorrowGoal.Length == 0)
            return BadRequest(new RequestResponse("Enter a goal for tomorrow."));

        var sourceDate = await AuthorDailyReport(user.Id, date).Select(r => r.SourceDate).SingleOrDefaultAsync(token);
        var count = await AuthorDailyReport(user.Id, date).ExecuteUpdateAsync(update => update
            .SetProperty(report => report.TodayGoal, todayGoal)
            .SetProperty(report => report.TomorrowGoal, tomorrowGoal), token);
        if (count == 0) return ReportNotFound();

        return Ok(DailyReportModel.FromReport(new DailyReport
        {
            UserId = user.Id, Author = user, Date = date, TodayGoal = todayGoal, TomorrowGoal = tomorrowGoal, SourceDate = sourceDate
        }));
    }

    [HttpDelete("daily/{authorId:guid}/{date}")]
    [RequireUser]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteDaily(Guid authorId, DateOnly date, CancellationToken token)
    {
        var user = (await users.GetUserAsync(User))!;
        if (user.Id != authorId) return NotReportAuthor();

        return await AuthorDailyReport(user.Id, date).ExecuteDeleteAsync(token) == 0 ? ReportNotFound() : NoContent();
    }

    [HttpPost("weekly")]
    [RequireUser]
    [ProducesResponseType<WeeklyReportModel>(StatusCodes.Status201Created)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SubmitWeekly(SubmitWeeklyReportModel model, CancellationToken token)
    {
        var thisWeekGoal = model.ThisWeekGoal?.Trim() ?? string.Empty;
        var nextWeekGoal = model.NextWeekGoal?.Trim() ?? string.Empty;
        if (model.WeekStart == default || model.WeekStart > Today || model.WeekStart.DayOfWeek != DayOfWeek.Monday ||
            (thisWeekGoal.Length == 0 && nextWeekGoal.Length == 0))
            return BadRequest(new RequestResponse("Select a valid week starting on Monday and enter at least one goal."));

        var user = (await users.GetUserAsync(User))!;
        if (model.SourceDate is { } source && (source >= model.WeekStart || !await context.WeeklyReports
            .AnyAsync(r => r.UserId == user.Id && r.WeekStart == source && r.NextWeekGoal != "", token)))
            return BadRequest(new RequestResponse("Select a valid earlier weekly report source."));
        var report = new WeeklyReport
        {
            UserId = user.Id, Author = user, WeekStart = model.WeekStart,
            ThisWeekGoal = thisWeekGoal, NextWeekGoal = nextWeekGoal, SourceDate = model.SourceDate
        };
        context.WeeklyReports.Add(report);
        try
        {
            await context.SaveChangesAsync(token);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "PK_WeeklyReports" })
        {
            return Conflict(new RequestResponse("A weekly report already exists for that week.", StatusCodes.Status409Conflict));
        }

        return StatusCode(StatusCodes.Status201Created, WeeklyReportModel.FromReport(report));
    }

    [HttpPut("weekly/{authorId:guid}/{weekStart}")]
    [RequireUser]
    [ProducesResponseType<WeeklyReportModel>(StatusCodes.Status200OK)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> EditWeekly(Guid authorId, DateOnly weekStart, EditWeeklyReportModel model,
        CancellationToken token)
    {
        var user = (await users.GetUserAsync(User))!;
        if (user.Id != authorId) return NotReportAuthor();

        var thisWeekGoal = model.ThisWeekGoal?.Trim() ?? string.Empty;
        var nextWeekGoal = model.NextWeekGoal?.Trim() ?? string.Empty;
        if (thisWeekGoal.Length == 0 && nextWeekGoal.Length == 0)
            return BadRequest(new RequestResponse("Enter at least one goal."));

        var sourceDate = await AuthorWeeklyReport(user.Id, weekStart).Select(r => r.SourceDate).SingleOrDefaultAsync(token);
        var count = await AuthorWeeklyReport(user.Id, weekStart).ExecuteUpdateAsync(update => update
            .SetProperty(report => report.ThisWeekGoal, thisWeekGoal)
            .SetProperty(report => report.NextWeekGoal, nextWeekGoal), token);
        if (count == 0) return ReportNotFound("weekly");

        return Ok(WeeklyReportModel.FromReport(new WeeklyReport
        {
            UserId = user.Id, Author = user, WeekStart = weekStart, ThisWeekGoal = thisWeekGoal, NextWeekGoal = nextWeekGoal, SourceDate = sourceDate
        }));
    }

    [HttpDelete("weekly/{authorId:guid}/{weekStart}")]
    [RequireUser]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteWeekly(Guid authorId, DateOnly weekStart, CancellationToken token)
    {
        var user = (await users.GetUserAsync(User))!;
        if (user.Id != authorId) return NotReportAuthor();

        return await AuthorWeeklyReport(user.Id, weekStart).ExecuteDeleteAsync(token) == 0
            ? ReportNotFound("weekly") : NoContent();
    }

    private IQueryable<WeeklyReport> AuthorWeeklyReport(Guid userId, DateOnly weekStart) =>
        context.WeeklyReports.Where(report => report.UserId == userId && report.WeekStart == weekStart);

    private IQueryable<DailyReport> AuthorDailyReport(Guid userId, DateOnly date) =>
        context.DailyReports.Where(report => report.UserId == userId && report.Date == date);

    private ObjectResult NotReportAuthor() =>
        StatusCode(StatusCodes.Status403Forbidden,
            new RequestResponse("Only the author can change this report.", StatusCodes.Status403Forbidden));

    private NotFoundObjectResult ReportNotFound(string type = "daily") =>
        NotFound(new RequestResponse($"The {type} report was not found.", StatusCodes.Status404NotFound));
}
