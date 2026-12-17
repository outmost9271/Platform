using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.MarketingPlans;
using Platform.Web.Features.Reports.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;

internal static partial class Workbench
{
    private static void AddReports(AppDbContext db, UserInfo[] people, SalesProject[] projects, Channel[] channels, DateOnly today)
    {
        var monday = MarketingPeriod.From("week", today.ToString("yyyy-MM-dd"))!.Value.Start;
        var days = Enumerable.Range(0, 9).Select(i => today.AddDays(-i))
            .Where(d => d.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday)).Take(5).Reverse().ToArray();

        // Each goal becomes the opening text for the next report of the same author and kind.
        void Journal(int person, string previousWeek, string thisWeek, string nextWeek, params string[] goals)
        {
            var author = people[person];
            var joined = BusinessDate.FromInstant(author.RegisterTimeUtc);
            var dates = days.Where(d => d >= joined).TakeLast(goals.Length - 1).ToArray();
            if (person == 0) dates = [today];
            for (int i = 0; i < dates.Length; i++)
                db.DailyReports.Add(new DailyReport
                {
                    UserId = author.Id, Date = dates[i], SourceDate = i == 0 ? null : dates[i - 1],
                    TodayGoal = goals[i], TomorrowGoal = goals[i + 1]
                });
            var lastMonday = monday.AddDays(-7);
            if (joined < monday)
                db.WeeklyReports.Add(new WeeklyReport
                {
                    UserId = author.Id, WeekStart = lastMonday, ThisWeekGoal = previousWeek, NextWeekGoal = thisWeek
                });
            db.WeeklyReports.Add(new WeeklyReport
            {
                UserId = author.Id, WeekStart = monday, SourceDate = joined < monday ? lastMonday : null,
                ThisWeekGoal = thisWeek, NextWeekGoal = nextWeek
            });
        }

        string Project(int person) => projects.Where(p => p.Stage < 6).OrderByDescending(p => p.OwnerId == people[person].Id)
            .ThenByDescending(p => p.UpdatedAt).First().Name;

        Journal(0, "核对在执行的合同与交付资源。", "梳理需要跨部门协调的项目，安排商务复核与技术支持。",
            "复盘重点项目转化情况，确定下一轮客户走访安排。",
            "对照销售预测核实每个项目的预计签约时间。\n和交付组确认两处现场的工程师排期。",
            $"和销售主管过一遍《{Project(0)}》的需求清单，确认厂商支持的时间窗口。");
        Journal(1, "核对各组商机质量，重新评估近期采购意向。", "主持经营例会，明确大额项目的报价边界和责任人。",
            "完成两家重点客户的高层拜访，争取确定预算批次。",
            "整理上月未进入立项的项目，按预算和时间拆分原因。", "召集销售主管复核高概率项目，更新预计签约额。",
            "与财务确认分期付款项目的账期上限。\n补充需要审批的折扣条款。", "复核两份厂商授权，确认维保年限和报价有效期。",
            "和渠道经理交换联合走访名单，避免重复联系。", "约交付负责人核实异地实施费用，调整商务报价口径。");
        Journal(2, "排查超两周无进展的线索，补齐联系人。", "完成三家客户的需求复核，安排售前参与技术交流。",
            "完成投标分工和商机逐项复盘，明确采购节点。",
            "与组员核对本周拜访计划，合并同一园区的行程。", "电话确认技术交流参会名单和议题，协调售前工程师。",
            "审阅客户经理提交的设备清单，核对备件数量。", "整理采购部门提出的付款条件，标注需财务确认的条款。",
            "对照客户原始需求核实报价范围，区分必选项和扩展项。");
        Journal(3, "收集园区改造范围和现场条件。", "和客户信息部门核实网络改造的停机窗口与验收标准。",
            "整理分批实施方案，争取客户确认第一批预算。",
            "约信息中心和现场负责人一起查看弱电间。", "清点机柜空位及光纤余量，记录需要补勘的楼层。",
            "同步现场照片与端口台账，确认新增点位由哪方施工。", "核算分区切换用时，和售前确认应急恢复预案。",
            $"跟进《{Project(3)}》，核实技术联系人和商务对接人。", "将沟通纪要发给客户，并约下一次方案评审。");
        Journal(4, "对照续保台账确认原厂服务期限。", "推进重点客户的存储扩容评估，明确交付边界。",
            "与厂商敲定供货周期及原有设备的折抵方案。",
            "整理近三个月的容量增长曲线，核对客户的保留周期。", "将归档数据与在线业务分开估算，复核冗余容量。",
            "和商务核对三年维保价格，列出延保和增购的差异。", $"向客户同步《{Project(4)}》的沟通纪要，补齐预算联系人。",
            "约采购经理确认付款节点，更新本月预计回款表。");
        Journal(5, "整理区域活动收集的名片和来访记录。", "回访有明确建设计划的客户，推动意向转立项。",
            "安排现场调研，争取拿到预算批复的时间表。",
            "和渠道核对园区走访名单，筛选近期有扩建安排的企业。", "电话回访上周交流会的三家意向客户，记录现有厂商品牌。",
            "向售前说明客户现网的接入方式，准备两页方案摘要。", "确认客户内部立项会的材料格式和提交时间。",
            "梳理今日回访中尚未明确的预算来源，补齐线索记录。", $"确认《{Project(5)}》后续沟通的负责人和会议时间。");
        Journal(6, "确认各区域合作方可投入的交付资源。", "落定联合走访日程，补齐两家渠道的授权材料。",
            "组织合作伙伴技术交流，核对联合报价清单。",
            "核对代理授权到期时间，请厂商补齐缺失的原件。", "按驻场能力和服务半径筛选本地合作方。",
            "发出联合拜访邀请，确认参会销售与技术人员。", $"与{channels[0].FullName}核实可支持的交付周期。",
            $"整理与{channels[1].FullName}的合作分工，明确谁负责客户现场勘查。");
        Journal(7, "复核未完结工单和备机占用情况。", "完成重点故障复盘，安排现场变更和回访。",
            "统一交付验收清单，组织一次恢复流程演练。",
            "按业务影响重新安排待处理工单，协调两处现场的人员。", "审核周末变更方案，补齐回退条件和联系人。",
            "复查上次现场遗留问题，确认备机与替换件到货时间。", "召集工程师复盘异常告警，分配整改责任人。",
            "抽查已关闭工单的回访情况，补齐客户确认记录。", "排定下周巡检路线，并与销售同步可用的售前时段。");
        Journal(8, "核对园区出口冗余链路和运行状态。", "定位两处无线覆盖盲区，复核交换机端口告警。",
            "分楼层调整接入点功率，安排业务时段回访。",
            "导出早高峰链路利用率，找出丢包时段。", "到现场核对光模块收发功率，并拍照记录链路标签。",
            "调整访客区信道规划，记录调整前后的漫游时延。", "复核晚高峰接入情况，向客户反馈告警收敛结果。",
            "整理巡检报告，标注需要更换的跳线和备件型号。");
        Journal(9, "检查核心业务备份任务和存储健康度。", "完成一次隔离恢复演练，核实关键业务的恢复耗时。",
            "调整备份保留策略，复核异地副本容量。",
            "复查凌晨备份失败的任务，核对目标端剩余空间。", "确认归档目录的保留期限，导出过期快照清单。",
            "在隔离环境恢复一份业务副本，核对文件数量与校验值。", "记录恢复耗时和磁盘吞吐，核对与服务约定的差距。",
            "检查调整策略后的首轮备份结果。\n将恢复步骤与值班人员过一遍。", "更新运维交接单，约客户确认下一次维护窗口。");
    }
}
