import type { DailyReportEntry, FollowUpSource } from './dailyReportExamples'

export type WeeklyReportEntry = DailyReportEntry & { weekStart: string }

const contributors: readonly {
  author: DailyReportEntry['author']
  project: string
  target: string
  results: string
  next: string
  source: FollowUpSource
  record: string
}[] = [
  {
    author: { id: 'lin', name: '林晓宁', position: '客户成功经理' },
    project: '海川科技',
    target: '推进上线验收，确认首批上线名单、报表口径和上线后的客户支持安排。',
    results:
      '本周完成了销售和客服两组的流程走查。已确认 12 项验收事项，其中 10 项通过，剩余两项是财务报表口径。客户已确认首批名单及首周值班安排。',
    next: '与财务负责人复核两项报表口径，确认后在验收会议上签收，并向各组发出上线须知。',
    source: 'customer_follow_up',
    record:
      '客户确认销售组先切换，客服组随后跟进。财务组暂时沿用旧报表，等新口径双方签字后再切换。已将确认结果同步给实施和支持同事。',
  },
  {
    author: { id: 'chen', name: '陈嘉树', position: '实施顾问' },
    project: '远山物流',
    target: '跑通数据导入、报价和审批的演练流程，找出影响首批上线的数据问题。',
    results:
      '完成两轮导入演练，共校验 328 条记录。第一轮发现的问题已逐项验证，仍有 6 条商品记录等待客户补充仓位归属。报价与审批流程已通过端到端验证。',
    next: '收齐缺少的仓位数据，完成第三轮演练，并向客户交付操作说明和核对清单。',
    source: 'implementation_ticket',
    record:
      '实施团队对客户、商品和仓位三类数据分别抽查。重复商品编码已由客户确认处理方式，缺少负责团队的记录留在核对清单，不会进入正式库。',
  },
  {
    author: { id: 'zhou', name: '周雨彤', position: '技术支持工程师' },
    project: '华辰制造',
    target: '恢复库存同步，验证故障数据全部补齐，并减少同类工单重复发生。',
    results:
      '定位到仓库编码映射不完整的问题，修复后对照客户台账补齐全部异常记录。持续观察三天无新增失败，并补充了值班排查指引。',
    next: '在试点仓库启用新映射检查，继续监控重试量，确认稳定后再推广到其他仓库。',
    source: 'service_ticket',
    record:
      '根据失败时间分批比对记录，区分自动重试与需要补映射的场景。客户复核了补同步后的库存数量；本周内同类工单没有再次重开。',
  },
  {
    author: { id: 'tang', name: '唐心怡', position: '客户顾问' },
    project: '启明商贸',
    target: '明确续约范围并提交可审批的报价。',
    results: '客户确认保留现有账号数，并要求将新增培训单独报价。已交付两版报价，采购负责人将在下周反馈选择。',
    next: '跟进采购反馈，收到审批意见后更新报价。',
    source: 'customer_follow_up',
    record: '客户确认续约中不改变当前账号规模。培训作为可选项列明人数、场次与有效期，客户可分开审批，不影响系统续费。',
  },
]

const completedWeeks = [
  { start: '2026-11-23', end: '2026-11-29' },
  { start: '2026-11-16', end: '2026-11-22' },
]

export const weeklyReportExamples: readonly WeeklyReportEntry[] = completedWeeks.flatMap(({ start, end }, weekIndex) =>
  contributors.map(({ author, project, target, results, next, source, record }, index) => {
    const idPrefix = `W-${start.replaceAll('-', '')}-${index + 1}`
    const actualResults = weekIndex === 0
    return {
      id: `weekly-${author.id}-${start}`,
      author,
      date: end,
      weekStart: start,
      todayGoal: actualResults ? `${target}\n\n${results}` : `确认${project}的本周处理范围。${target}`,
      tomorrowGoal: actualResults ? next : '按确认过的范围执行下一轮验证，汇总已解决事项及仍需客户确认的问题。',
      followUps: [
        {
          id: `${idPrefix}-01`,
          source,
          title: `${project}｜${actualResults ? '本周进展复盘' : '需求与验收范围确认'}`,
          content: actualResults ? `${results}\n\n${record}` : `双方共同核对了本阶段的优先事项。${record}`,
        },
        {
          id: `${idPrefix}-02`,
          source: 'implementation_ticket',
          title: `${project}｜下阶段工作交接`,
          content: `按事项记录了负责人、处理状态和预期完成时间。${actualResults ? next : '客户将补充测试资料，交付团队据此准备下一轮验证。'}`,
        },
      ],
    }
  })
)

export function weeklyReportReferenceExamples(start: string) {
  const stamp = start.replaceAll('-', '')
  return [
    weeklyReportExamples[0].followUps[0],
    weeklyReportExamples[1].followUps[0],
    weeklyReportExamples[2].followUps[0],
  ].map((entry, index) => ({ ...entry, id: `W-${stamp}-${String(index + 1).padStart(2, '0')}` }))
}
