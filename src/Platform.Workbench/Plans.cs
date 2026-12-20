using System.ComponentModel.DataAnnotations;
using System.Globalization;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.MarketingPlans;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;

internal static partial class Workbench
{
    private static MarketingPeriod WeekOf(DateOnly date) =>
        MarketingPeriod.From("week", date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture))!.Value;

    private static MarketingProjectInput NextStep(SalesProject project)
    {
        var path = SalesProjectRules.StagePath(project.IsSimplified);
        var target = path.FirstOrDefault(stage => stage > project.Stage, 6);
        return new(project.Id, project.Stage, target, target switch {
            2 => "带方案拜访使用部门，确认预期收益和验收标准。",
            3 => "请客户确认立项负责人、预算来源和审批时间。",
            4 => "核对采购方式和交付范围，准备分项报价。",
            5 => "对照评分细则复核报价，明确技术和商务标书分工。",
            6 => "跟进采购结果，核实成交情况并归档。",
            _ => throw new InvalidOperationException($"{project.Name} 的目标阶段无效。")
        });
    }

    private static async Task AddPlans(AppDbContext db, UserInfo[] people, SalesProject[] projects, Client[] clients,
        DateOnly today, Random random)
    {
        var plans = new MarketingPlanService(db);
        var week = WeekOf(today);
        var firstWeek = WeekOf(YearStart);
        var weeks = Enumerable.Range(0, (week.Start.DayNumber - firstWeek.Start.DayNumber) / 7 + 1)
            .Select(i => new MarketingPeriod("week", firstWeek.Start.AddDays(i * 7)));
        // A month that starts mid-week also needs a plan before its first Monday.
        var periods = weeks.Append(new MarketingPeriod("month", new DateOnly(today.Year, today.Month, 1)))
            .SelectMany(p => p.Hierarchy().Reverse()).Distinct().ToArray();
        var open = projects.Where(p => p.Stage < 6).Select(p => new {
            p.OwnerId, Target = NextStep(p), Created = BusinessDate.FromInstant(p.CreatedAt),
            Dates = p.Read().FollowUps.Select(f => f.Date).ToArray()
        }).ToArray();
        var visits = db.CustomerFollowUps.Local.Where(f => f.FollowUpType == CustomerFollowUp.KeyContactBreakthrough)
            .ToLookup(f => (WeekOf(f.Date).Start, f.CustomerId));
        string[] outreach = [
            "确认客户方的评审负责人，约定联合评审时间。", "了解预算批次，争取安排与分管负责人的会面。",
            "核实采购决策流程，请对方引荐商务负责人。", "核对现场勘查范围，约相关部门一同踏勘。",
            "了解本轮扩容预算，确认设备选型由谁审批。", "确认恢复时间要求，邀请业务骨干参加演练。",
            "确认联合走访名单，约定客户与合作方的沟通时间。", "核对交付验收标准，确认现场签字人。"
        ];

        MarketingPlanInput WeeklyInput(MarketingPeriod period, string date, int person, decimal monthlyAmount)
        {
            var owner = people[person];
            var customers = clients.OrderBy(_ => random.Next()).ToArray();
            var opportunities = customers.Take(random.Next(1, 4)).Zip(Portfolio.OrderBy(_ => random.Next()),
                (client, topic) => new MarketingOpportunityInput(client.Customer.Id, topic.Title,
                    $"{topic.Need}约{client.Contact.Name}核实影响范围，评估以下方案：{topic.Scope}"));

            // 优先本人项目，兼顾周内已跟进、待跟进和准备完结的项目。
            bool Within(DateOnly day) => day >= period.Start && day <= period.End;
            var active = open.Where(p => p.Created <= period.End)
                .OrderByDescending(p => p.OwnerId == owner.Id).ThenBy(_ => random.Next()).ToArray();
            var followed = active.FirstOrDefault(p => p.Dates.Any(Within));
            var pending = active.FirstOrDefault(p => !p.Dates.Any(Within));
            var closing = active.FirstOrDefault(p => p.Target.TargetStage == 6);
            var selected = active.OrderByDescending(p => p == followed || p == pending || p == closing).Take(3).ToArray();
            if (selected.Length == 0 || (period == week && !selected.Any(p => p.OwnerId == owner.Id)))
                throw new InvalidOperationException($"{Display(owner)} 的{period.Label}缺少可推进的项目。");

            // 合并同周、同客户的关键人突破跟进。首项优先选已覆盖的人，末项优先选待联系的人。
            var targets = customers.Select(client => {
                var id = client.Customer.Id;
                var reached = visits[(period.Start, id)].SelectMany(f => f.ContactIds).ToHashSet();
                var contacts = client.Contacts.Where(c => c.IsEmployed == true && BusinessDate.FromInstant(c.CreatedAt) <= period.End)
                    .OrderByDescending(c => reached.Contains(c.Id)).ThenBy(_ => random.Next()).Select(c => c.Id).ToArray();
                if (contacts.Length < 2) throw new InvalidOperationException($"{client.Alias} 在{period.Label}的在职联系人不足两人。");
                return new { Id = id, Contacts = contacts, Reached = reached.Count };
            }).OrderByDescending(c => c.Reached).ToArray();
            var first = targets[0];
            var last = targets[^1];
            var multi = person % 2 == 0;
            var goal = decimal.Round(monthlyAmount * 7 / DateTime.DaysInMonth(period.Start.Year, period.Start.Month), 2,
                MidpointRounding.AwayFromZero);
            return new(period.Kind, date, PerformanceGoal: goal, OpportunityItems: [.. opportunities],
                Projects: [.. selected.Select(p => p.Target)], Breakthroughs: [
                    new(first.Id, multi ? first.Contacts[..2] : [first.Contacts[0]], "核实使用部门的优先需求，争取安排现场评审。"),
                    new(last.Id, multi ? [last.Contacts[^1]] : last.Contacts[^2..], outreach[person])
                ]);
        }

        for (int i = 0; i < people.Length; i++)
        {
            var owner = people[i];
            var monthlyAmount = random.Next(25, 46) * 10000m;
            foreach (var period in periods)
            {
                var plan = new MarketingPlan { UserId = owner.Id, Kind = period.Kind, Start = period.Start };
                var date = period.Start.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                var input = period.Kind == "week" ? WeeklyInput(period, date, i, monthlyAmount)
                    : new MarketingPlanInput(period.Kind, date,
                        OpportunityAmount: monthlyAmount * (period.Kind switch { "year" => 12, "quarter" => 3, _ => 1 }));
                Validator.ValidateObject(input, new ValidationContext(input), validateAllProperties: true);
                if (await plans.SetTargets(plan, input, default) is { } error)
                    throw new InvalidOperationException($"{Display(owner)} 的{period.Label}：{error}");
                plan.Version = 1;
                db.MarketingPlans.Add(plan);
            }
        }
    }
}
