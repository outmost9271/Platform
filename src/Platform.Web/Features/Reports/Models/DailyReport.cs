using Platform.Web.Features.Account.Models;

namespace Platform.Web.Features.Reports.Models;

public sealed class DailyReport
{
    public const int MaxGoalLength = 4000;

    public Guid UserId { get; set; }
    public UserInfo Author { get; set; } = null!;
    public DateOnly Date { get; set; }
    public DateOnly? SourceDate { get; set; }
    public string TodayGoal { get; set; } = string.Empty;
    public string TomorrowGoal { get; set; } = string.Empty;
}
