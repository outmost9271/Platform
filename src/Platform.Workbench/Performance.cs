using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Performance;
using Platform.Web.Infrastructure.Database;

internal static partial class Workbench
{
    private static void AddPerformance(AppDbContext db, UserInfo[] people, DateOnly today)
    {
        var month = new DateOnly(today.Year, today.Month, 1);
        AddGroup("行业服务组", [0, 3, 4], [1, 2], true);
        AddGroup("技术交付组", [7, 5, 6], [0, 1], false);

        void AddGroup(string name, int[] team, int[] reviewers, bool drafting)
        {
            var group = new PerformanceGroup
            {
                Name = name, LeaderId = people[team[0]].Id,
                MemberIds = [.. team.Skip(1).Select(i => people[i].Id)],
                ReviewerIds = [.. reviewers.Select(i => people[i].Id)]
            };
            db.PerformanceGroups.Add(group);
            for (var offset = 0; offset <= 2; offset++)
            {
                var cycle = new PerformanceCycle { GroupId = group.Id, LeaderId = group.LeaderId, Month = month.AddMonths(-offset) };
                var members = team.Select(i => Sheet(people[i], i)).ToArray();
                if (members.Any(m => !PerformanceRow.Valid(m.Rows))) throw new InvalidOperationException("考核项目无效。");
                var plans = members.Select(m => m.WithoutResults()).ToArray();
                cycle.Store(plans);
                if (!drafting || offset != 0)
                {
                    if (cycle.Submit(plans, false) is { } planError) throw new InvalidOperationException(planError);
                    cycle.Store(members);
                    cycle.Version++;
                    if ((offset == 2 || !drafting && offset == 1) && cycle.Submit(members, true) is { } resultError)
                        throw new InvalidOperationException(resultError);
                }
                if (cycle.PlanSubmitted && (cycle.PublishedContent == null || cycle.HasResultChanges(members) ||
                    !cycle.ReadPublished().SelectMany(m => m.Rows).SequenceEqual((cycle.ResultSubmitted ? members : plans).SelectMany(m => m.Rows))))
                    throw new InvalidOperationException("组内考核和上级查阅内容不符。");
                db.PerformanceCycles.Add(cycle);
            }
        }

        static PerformanceMember Sheet(UserInfo person, int index)
        {
            var count = 2 + index % 3;
            return new PerformanceMember(person.Id, Display(person), person.Position,
            [
                new(Guid.CreateVersion7(), "项目交付", 35, $"完成 {count} 项交付，取得客户验收记录。", "每少一项扣 10 分，提前验收另计 2 分。", "交付验收单",
                    $"已完成 {count} 项交付，验收资料已归档。", 35, 35),
                new(Guid.CreateVersion7(), "主动服务", 25, "完成 3 次核心客户健康巡检，跟进发现的风险。", "每少一次扣 5 分，额外巡检一次加 1 分。", "巡检报告",
                    "完成 4 次巡检，已闭环处理发现的问题。", 26, 26),
                new(Guid.CreateVersion7(), "工单闭环", 20, "本月工单全部完成回访。", "按回访完成比例计分。", "服务工单",
                    "所有已处理工单均完成回访。", 20, 20),
                new(Guid.CreateVersion7(), "经验沉淀", 20, "完成两篇故障复盘并组织内部分享。", "每篇复盘 7.5 分，内部分享 5 分。", "部门知识库",
                    "已完成一篇复盘和内部分享。", 12.5m, 12.5m)
            ]);
        }
    }
}
