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
        string[] focus = ["组织商机评审，明确重点项目分工", "确认本周报价审批安排", "复盘停滞线索，重新分配拜访计划",
            "核实园区机房勘查时间", "整理存储扩容的选型差异表", "回访上次技术交流的意向客户", "收集厂商联合授权文件"];
        string[] tasks = ["核对投标保证金退还节点", "更新售前资源排期表", "校对维保服务范围与响应时限", "提交异地出差预算",
            "核实新签合同的付款方式", "确认联合交流会场地与参会人数", "更新常用产品的交货周期", "整理客户回访纪要与待办清单",
            "确认新一轮厂商培训名单", "补齐重点客户的决策人信息", "复核折扣申请与有效期", "同步技术方案的最新版本"];
        for (int i = 0; i < focus.Length; i++)
        {
            var owner = people[i];
            var registered = BusinessDate.FromInstant(owner.RegisterTimeUtc);
            // Expand after filtering: even a newly registered user's current week may start in the previous year.
            var periods = new[] { lastMonth, lastWeek, month, week }.Where(p => p.End >= registered)
                .SelectMany(p => p.Hierarchy().Reverse()).Distinct();
            var monthlyAmount = random.Next(180, 351) * 10000m;
            foreach (var period in periods)
            {
                var plan = new MarketingPlan { UserId = owner.Id, Kind = period.Kind, Start = period.Start };
                if (period.Kind != "week")
                {
                    plan.OpportunityAmount = monthlyAmount * (period.Kind switch { "year" => 12, "quarter" => 3, _ => 1 });
                    plan.Version = 1;
                    db.MarketingPlans.Add(plan);
                    continue;
                }
                // Prefer the owner's opportunities. Include shared work and a mix of completed and open targets.
                var active = projects.Where(p => p.Stage < 6 && BusinessDate.FromInstant(p.CreatedAt) <= period.End)
                    .OrderByDescending(p => p.OwnerId == owner.Id).ThenBy(_ => random.Next()).ToArray();
                var followed = active.FirstOrDefault(p => MarketingPlanService.LatestFollowUp(p, period.Start, period.End) != null);
                var partners = channels.Where(c => BusinessDate.FromInstant(c.CreatedAt) <= period.End)
                    .OrderByDescending(c => db.ChannelFollowUps.Local.Any(f => f.ChannelId == c.Id && f.Date >= period.Start && f.Date <= period.End))
                    .ThenBy(_ => random.Next()).ToArray();
                var count = random.Next(2, 5);
                var work = tasks.OrderBy(_ => random.Next()).Take(2)
                    .Select((title, index) => new MarketingTask(title, index == 0 || random.Next(3) == 0)).ToList();
                if (period == week) work.Insert(0, new(focus[i], false));
                var input = new MarketingPlanInput(period.Kind, period.Start.ToString("yyyy-MM-dd"), count,
                    count * random.Next(12, 36) * 10000m,
                    active.OrderByDescending(p => p == followed).Take(3).Select(p => p.Id).ToArray(),
                    partners.Take(1).Concat(partners.TakeLast(1)).Select(c => c.Id).Distinct().ToArray(), [.. work]);
                if (await plans.SetTargets(plan, input, await plans.CanAccessChannels(owner.Id, default), default) is { } error)
                    throw new InvalidOperationException(error);
                plan.Version = 1;
                db.MarketingPlans.Add(plan);
            }
        }
    }
}
