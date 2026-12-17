using Platform.Web.Features.Account.Models;

namespace Platform.Web.Features.Reports.Models;

public sealed class WeeklyReport
{
    public const int MaxGoalLength = DailyReport.MaxGoalLength;
    public const string MondayConstraint = "EXTRACT(ISODOW FROM \"WeekStart\") = 1";

    public Guid UserId { get; set; }
    public UserInfo Author { get; set; } = null!;
    public DateOnly WeekStart { get; set; }
    public DateOnly? SourceDate { get; set; }
    public string ThisWeekGoal { get; set; } = string.Empty;
    public string NextWeekGoal { get; set; } = string.Empty;
}
