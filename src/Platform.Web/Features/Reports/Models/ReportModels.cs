using System.ComponentModel.DataAnnotations;
using Platform.Web.Features.Account.Models;

namespace Platform.Web.Features.Reports.Models;

public sealed record SubmitDailyReportModel(
    DateOnly Date,
    [StringLength(DailyReport.MaxGoalLength)] string? TodayGoal,
    [Required, StringLength(DailyReport.MaxGoalLength)] string? TomorrowGoal,
    DateOnly? SourceDate = null);

public sealed record EditDailyReportModel(
    [StringLength(DailyReport.MaxGoalLength)] string? TodayGoal,
    [Required, StringLength(DailyReport.MaxGoalLength)] string? TomorrowGoal);

public sealed record SubmitWeeklyReportModel(
    DateOnly WeekStart,
    [StringLength(WeeklyReport.MaxGoalLength)] string? ThisWeekGoal,
    [StringLength(WeeklyReport.MaxGoalLength)] string? NextWeekGoal,
    DateOnly? SourceDate = null);

public sealed record EditWeeklyReportModel(
    [StringLength(WeeklyReport.MaxGoalLength)] string? ThisWeekGoal,
    [StringLength(WeeklyReport.MaxGoalLength)] string? NextWeekGoal);

public sealed record ReportAuthorModel(Guid Id, string Name, string Position, string? AvatarUrl)
{
    public static ReportAuthorModel FromUser(UserInfo user) => new(
        user.Id, user.RealName ?? user.UserName ?? string.Empty, user.Position, user.AvatarUrl);
}

public sealed record DailyReportModel(
    DateOnly Date, string TodayGoal, string TomorrowGoal, ReportAuthorModel Author, DateOnly? SourceDate = null)
{
    public static DailyReportModel FromReport(DailyReport report) => new(
        report.Date, report.TodayGoal, report.TomorrowGoal,
        ReportAuthorModel.FromUser(report.Author), report.SourceDate);
}

public sealed record WeeklyReportModel(
    DateOnly WeekStart, DateOnly WeekEnd, string ThisWeekGoal, string NextWeekGoal, ReportAuthorModel Author, DateOnly? SourceDate = null)
{
    public static WeeklyReportModel FromReport(WeeklyReport report) => new(
        report.WeekStart, report.WeekStart.AddDays(6), report.ThisWeekGoal, report.NextWeekGoal,
        ReportAuthorModel.FromUser(report.Author), report.SourceDate);
}

public sealed record ReportsWorkspaceModel(
    DateOnly Today, Guid? UserId, string? RequestToken, string FollowUp,
    DailyReportModel[] DailyReports, WeeklyReportModel[] WeeklyReports);
