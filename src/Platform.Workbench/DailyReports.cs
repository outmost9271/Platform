using Platform.Web.Features.Account.Models;
using Platform.Web.Features.DailyReports;
using Platform.Web.Infrastructure.Database;

internal static partial class Workbench
{
    private static async Task AddDailyReports(AppDbContext db, UserInfo[] people, DateOnly today)
    {
        // Follow-ups are already persisted in this transaction. Leave the administrator's day open.
        await Submit(people[3], today, 12, "整理了六处分支的线路清单。",
            "麓衡的联合评审已定下时间。分支割接只能在闭店后进行，不能把六处排在同一晚。",
            "发出评审邀请，附上方案摘要。\n等报价批复后，先和两处站点确认割接窗口。");
        await Submit(people[5], today, 28, "和交付组核完了夜间变更值班表。",
            "原厂已确认旧策略兼容，但还要让现场人员能按步骤回退。财务组首批只开放二十台终端。",
            "把防火墙回退步骤补进技术响应，再把终端例外放行清单交法务确认。");

        // The workbench's people and accounts do not predate January 1.
        if (today == YearStart) return;
        await Submit(people[3], today.AddDays(-1), 5, "",
            "汀港的使用部门还没有确认排期，只联系采购定不下联合评审时间。",
            "把两个备选时段发给对方，请使用部门一起确认。");
        await Submit(people[0], InYear(today.AddDays(-3)), 36, "和工程组核对了光功率计的借用安排。",
            "澄汐北楼的竣工图上有两对空闲纤芯，还不能据此确认两端都能用。",
            "安排工程组复测两端光功率，把结果交给项目负责人蒋晓岚。");

        async Task Submit(UserInfo author, DateOnly date, int minute, string otherWork, string review, string tomorrow)
        {
            var submitted = At(date, 18, minute);
            var items = await DailyReportSources.LoadAsync(db, author.Id, date, default);
            if (items.Length == 0 || items.Any(f => f.CreatedAt > submitted))
                throw new InvalidOperationException($"{Display(author)} 的 {date:yyyy-MM-dd} 日报缺少跟进或早于跟进录入。");
            var report = new DailyReport
            {
                UserId = author.Id, UserName = Display(author), Date = date, OtherWork = otherWork,
                Review = review, Tomorrow = tomorrow, SubmittedAt = submitted, UpdatedAt = submitted, Version = 1
            };
            report.SetFollowUps(items);
            db.DailyReports.Add(report);
        }
    }
}
