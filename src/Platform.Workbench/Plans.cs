using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.MarketingPlans;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;

internal static partial class Workbench
{
    private static async Task AddPlans(AppDbContext db, UserInfo[] people, SalesProject[] projects, Channel[] channels,
        DateOnly today, Random random)
    {
        var plans = new MarketingPlanService(db);
        var week = MarketingPeriod.From("week", today.ToString("yyyy-MM-dd"))!.Value;
        var month = MarketingPeriod.From("month", today.ToString("yyyy-MM-dd"))!.Value;
        var lastWeek = new MarketingPeriod("week", week.Start.AddDays(-7));
        var lastMonth = new MarketingPeriod("month", month.Start.AddMonths(-1));
        (string Weekly, string Monthly)[] focus = [
            ("组织商机评审，明确重点项目分工", "复核大额项目的毛利及交付风险"),
            ("确认本周报价审批安排", "梳理区域销售预测与重点行业名单"),
            ("复盘停滞线索，重新分配拜访计划", "带队完成重点客户季度回访"),
            ("核实园区机房勘查时间", "汇总制造行业客户的扩建需求"),
            ("整理存储扩容的选型差异表", "跟进到期维保客户的续签意向"),
            ("回访上次技术交流的意向客户", "安排区域客户现场调研"),
            ("收集厂商联合授权文件", "完成合作伙伴分级与资源盘点")
        ];
        string[] tasks = ["核对投标保证金退还节点", "更新售前资源排期表", "校对维保服务范围与响应时限", "提交异地出差预算",
            "核实新签合同的付款方式", "确认联合交流会场地与参会人数", "更新常用产品的交货周期", "整理客户回访纪要与待办清单",
            "确认新一轮厂商培训名单", "补齐重点客户的决策人信息", "复核折扣申请与有效期", "同步技术方案的最新版本"];
        for (int i = 0; i < focus.Length; i++)
        {
            var owner = people[i];
            foreach (var period in new[] { lastMonth, lastWeek, month, week })
            {
                if (period.End < BusinessDate.FromInstant(owner.RegisterTimeUtc)) continue;
                var monthly = period.Kind == "month";
                var current = period.End >= today;
                var plan = new MarketingPlan { UserId = owner.Id, Kind = period.Kind, Start = period.Start };
                // Prefer the owner's opportunities. Include shared work and a mix of completed and open targets.
                var active = projects.Where(p => p.Stage < 6 && BusinessDate.FromInstant(p.CreatedAt) <= period.End)
                    .OrderByDescending(p => p.OwnerId == owner.Id).ThenBy(_ => random.Next()).ToArray();
                var followed = active.FirstOrDefault(p => MarketingPlanService.LatestFollowUp(p, period.Start, period.End) != null);
                var partners = channels.Where(c => BusinessDate.FromInstant(c.CreatedAt) <= period.End)
                    .OrderByDescending(c => db.ChannelFollowUps.Local.Any(f => f.ChannelId == c.Id && f.Date >= period.Start && f.Date <= period.End))
                    .ThenBy(_ => random.Next()).ToArray();
                var count = monthly ? random.Next(4, 9) : random.Next(2, 5);
                var work = tasks.OrderBy(_ => random.Next()).Take(monthly ? 3 : 2)
                    .Select((title, index) => new MarketingTask(title, index == 0 || random.Next(3) == 0)).ToList();
                if (current) work.Insert(0, new(monthly ? focus[i].Monthly : focus[i].Weekly, false));
                var input = new MarketingPlanInput(period.Kind, period.Start.ToString("yyyy-MM-dd"), count,
                    count * random.Next(12, 36) * 10000m,
                    active.OrderByDescending(p => p == followed).Take(monthly ? 5 : 3).Select(p => p.Id).ToArray(),
                    partners.Take(1).Concat(partners.TakeLast(monthly ? 3 : 1)).Select(c => c.Id).Distinct().ToArray(), [.. work]);
                if (await plans.SetTargets(plan, input, await plans.CanAccessChannels(owner.Id, default), default) is { } error)
                    throw new InvalidOperationException(error);
                plan.Version = 1;
                db.MarketingPlans.Add(plan);
            }
        }
    }
}
