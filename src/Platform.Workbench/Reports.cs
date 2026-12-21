using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Reports.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;

internal static partial class Workbench
{
    private static void AddReports(AppDbContext db, UserInfo[] people, SalesProject[] projects, DateOnly today, Random random)
    {
        var monday = WeekOf(today).Start;
        var days = Enumerable.Range(0, today.DayOfYear).Select(YearStart.AddDays)
            .Where(d => d == today || d.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday)).ToArray();
        var firstMonday = WeekOf(YearStart).Start;
        var plans = db.MarketingPlans.Local.Where(p => p.Kind == "week").ToDictionary(p => (p.UserId, p.Start), p => p.Read());
        var projectsById = projects.ToDictionary(p => p.Id, p => new {
            p.Name, p.OwnerId, Created = BusinessDate.FromInstant(p.CreatedAt), FollowUps = p.Read().FollowUps
        });

        // Each goal becomes the opening text for the next report of the same author and kind.
        void Journal(int person, string previousWeek, string thisWeek, string nextWeek, params string[] goals)
        {
            var author = people[person];
            // 从本人对应周的计划取材，不在历史目标中引用当时还没建档的项目或后来的跟进。
            string Work(DateOnly date)
            {
                var targets = plans[(author.Id, WeekOf(date).Start)];
                var project = targets.Projects.Select(p => projectsById[p.Id]).Where(p => p.Created <= date)
                    .OrderByDescending(p => p.OwnerId == author.Id).ThenBy(_ => random.Next()).FirstOrDefault();
                if (project == null || (date != today && random.Next(5) == 0))
                {
                    var item = targets.OpportunityItems[random.Next(targets.OpportunityItems.Length)];
                    return $"{item.CustomerName}《{item.Name}》：{item.Description}";
                }
                var follow = project.FollowUps.FirstOrDefault(f => f.Date <= date && !string.IsNullOrWhiteSpace(f.NextPlan));
                return $"《{project.Name}》：{follow?.NextPlan ?? "约客户核对业务范围与采购时间。"}";
            }
            string? carry = null;
            DateOnly? previous = null;
            for (var i = 0; i < days.Length; i++)
            {
                var day = days[i];
                if (day < monday && random.Next(8) == 0) continue;
                var index = days.Length - 1 - i;
                var next = index < goals.Length ? goals[^(index + 1)] : Work(day) + "\n" + goals[random.Next(goals.Length)];
                if (day == today) next += "\n" + Work(day);
                if (string.IsNullOrWhiteSpace(next)) throw new InvalidOperationException($"{Display(author)} 的 {day:yyyy-MM-dd} 日报缺少明日目标。");
                db.DailyReports.Add(new DailyReport {
                    UserId = author.Id, Date = day, SourceDate = previous, TodayGoal = carry ?? goals[0], TomorrowGoal = next
                });
                carry = next;
                previous = day;
            }
            var current = plans[(author.Id, monday)];
            var opportunity = current.OpportunityItems[0];
            var breakthrough = current.Breakthroughs[^1];
            var names = string.Join("、", breakthrough.Contacts.Select(c => c.Name));
            carry = null;
            for (var start = firstMonday; start <= monday; start = start.AddDays(7))
            {
                var next = (monday.DayNumber - start.DayNumber) switch {
                    0 => $"{nextWeek}\n与{opportunity.CustomerName}讨论《{opportunity.Name}》的实施范围。" +
                        $"\n联系{breakthrough.CustomerName}的{names}，{breakthrough.Description}",
                    7 => thisWeek, 14 => previousWeek,
                    _ => Work(start.AddDays(6)) + "\n" + goals[random.Next(goals.Length)]
                };
                db.WeeklyReports.Add(new WeeklyReport {
                    UserId = author.Id, WeekStart = start, SourceDate = carry == null ? null : start.AddDays(-7),
                    ThisWeekGoal = carry ?? (start == monday ? thisWeek : previousWeek), NextWeekGoal = next
                });
                carry = next;
            }
        }

        Journal(0, "核对在执行的合同与交付资源。", "梳理需要跨部门协调的项目，安排商务复核与技术支持。",
            "复盘重点项目转化情况，确定下一轮客户走访安排。",
            "对照销售预测核实每个项目的预计签约时间。\n和交付组确认两处现场的工程师排期。",
            "和销售主管过一遍重点项目的需求清单，确认厂商支持的时间窗口。");
        Journal(1, "核对各组商机质量，重新评估近期采购意向。", "主持经营例会，明确大额项目的报价边界和责任人。",
            "完成两家重点客户的高层拜访，争取确定预算批次。",
            "整理上月未进入立项的项目，按预算和时间拆分原因。", "召集销售主管复核高概率项目，更新预计签约额。",
            "与财务确认分期付款项目的账期上限。\n补充需要审批的折扣条款。", "复核两份厂商授权，确认维保年限和报价有效期。",
            "和渠道经理交换联合走访名单，避免重复联系。", "约交付负责人核实异地实施费用，调整商务报价口径。");
        Journal(2, "回访超过两周无进展的项目，确认下一步安排。", "完成三家客户的需求复核，安排售前参与技术交流。",
            "完成投标分工和商机逐项复盘，明确采购节点。",
            "与组员核对本周拜访计划，合并同一园区的行程。", "电话确认技术交流参会名单和议题，协调售前工程师。",
            "审阅客户经理提交的设备清单，核对备件数量。", "整理采购部门提出的付款条件，标注需财务确认的条款。",
            "对照客户原始需求核实报价范围，区分必选项和扩展项。");
        Journal(3, "收集园区改造范围和现场条件。", "和客户信息部门核实网络改造的停机窗口与验收标准。",
            "整理分批实施方案，争取客户确认第一批预算。",
            "约信息中心和现场负责人一起查看弱电间。", "清点机柜空位及光纤余量，记录需要补勘的楼层。",
            "同步现场照片与端口台账，确认新增点位由哪方施工。", "核算分区切换用时，和售前确认应急恢复预案。",
            "与信息部门核实技术联系人和商务对接人。", "将沟通纪要发给客户，并约下一次方案评审。");
        Journal(4, "对照续保台账确认原厂服务期限。", "推进重点客户的存储扩容评估，明确交付边界。",
            "与厂商敲定供货周期及原有设备的折抵方案。",
            "整理近三个月的容量增长曲线，核对客户的保留周期。", "将归档数据与在线业务分开估算，复核冗余容量。",
            "和商务核对三年维保价格，列出延保和增购的差异。", "向客户同步扩容沟通纪要，补齐预算联系人。",
            "约采购经理确认付款节点，更新本月预计回款表。");
        Journal(6, "确认各区域合作方可投入的交付资源。", "落定联合走访日程，补齐两家渠道的授权材料。",
            "组织合作伙伴技术交流，核对联合报价清单。",
            "核对代理授权到期时间，请厂商补齐缺失的原件。", "按驻场能力和服务半径筛选本地合作方。",
            "发出联合拜访邀请，确认参会销售与技术人员。", "向客户确认可进场日期，核实交付周期。",
            "与售前确认现场勘查分工，把技术问题清单发给客户。");
        Journal(7, "复核未完结工单和备机占用情况。", "完成重点故障复盘，安排现场变更和回访。",
            "统一交付验收清单，组织一次恢复流程演练。",
            "按业务影响重新安排待处理工单，协调两处现场的人员。", "审核周末变更方案，补齐回退条件和联系人。",
            "复查上次现场遗留问题，确认备机与替换件到货时间。", "召集工程师复盘异常告警，分配整改责任人。",
            "抽查已关闭工单的回访情况，补齐客户确认记录。", "排定下周巡检路线，并与销售同步可用的售前时段。");
        Journal(5, "检查核心业务备份任务和存储健康度。", "完成一次隔离恢复演练，核实关键业务的恢复耗时。",
            "调整备份保留策略，复核异地副本容量。",
            "复查凌晨备份失败的任务，核对目标端剩余空间。", "确认归档目录的保留期限，导出过期快照清单。",
            "在隔离环境恢复一份业务副本，核对文件数量与校验值。", "记录恢复耗时和磁盘吞吐，核对与服务约定的差距。",
            "检查调整策略后的首轮备份结果。\n将恢复步骤与值班人员过一遍。", "更新运维交接单，约客户确认下一次维护窗口。");
    }
}
