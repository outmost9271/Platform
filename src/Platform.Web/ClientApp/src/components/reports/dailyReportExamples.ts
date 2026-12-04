export type FollowUpSource = 'service_ticket' | 'implementation_ticket' | 'customer_follow_up'

export interface DailyReportEntry {
  id: string
  author: { id: string; name: string; position: string; avatarUrl?: string }
  date: string
  todayGoal: string
  followUps: { id: string; source: FollowUpSource; title: string; content: string }[]
  tomorrowGoal: string
}

// Keep detailed examples for layout checks, including multiline source text.
const detailedExamples: readonly DailyReportEntry[] = [
  {
    id: 'daily-lin-2026-12-03',
    author: { id: 'lin', name: '林晓宁', position: '客户成功经理' },
    date: '2026-12-03',
    todayGoal: '完成海川科技上线前的客户确认；推进华辰制造的库存同步工单；跟进启明商贸续约。',
    followUps: [
      {
        id: 'FW-20261203-018',
        source: 'service_ticket',
        title: '华辰制造｜库存同步异常',
        content:
          '客户反馈上午有 12 条库存变更未同步。已核对记录，确认其中 9 条进入了重试队列，另外 3 条因仓库编码未映射被拦截。与客户确认正确编码后补齐映射，重新执行同步；客户复核了库存数量，12 条记录均已恢复。\n已在工单补充排查过程和核对结果，明早继续观察自动同步。',
      },
      {
        id: 'SS-20261203-006',
        source: 'implementation_ticket',
        title: '海川科技｜上线前验收准备',
        content:
          '与实施同事走查了账号权限、数据导入和审批流程。客户确认首批上线人员为销售组和客服组；财务组待补齐用户名单后再开通。验收清单已更新，客户将于明日下午集中确认剩余两项报表口径。',
      },
      {
        id: 'GJ-20261203-024',
        source: 'customer_follow_up',
        title: '启明商贸｜年度续约沟通',
        content:
          '与客户联系人确认续约范围仍包含现有的 30 个账号。客户希望把培训作为可选项单列，方便内部审批。已发送两份报价说明，并约定周五跟进采购反馈。',
      },
    ],
    tomorrowGoal: '复核华辰制造同步情况；与海川科技确认剩余报表口径；准备续约报价的常见问题说明。',
  },
  {
    id: 'daily-chen-2026-12-03',
    author: { id: 'chen', name: '陈嘉树', position: '实施顾问' },
    date: '2026-12-03',
    todayGoal: '完成远山物流基础数据导入演练，明确上线前需要客户补齐的资料。',
    followUps: [
      {
        id: 'SS-20261203-009',
        source: 'implementation_ticket',
        title: '远山物流｜基础数据导入演练',
        content:
          '已在测试环境导入客户与商品主数据，共校验 128 条记录。发现 4 条商品编码重复、2 条客户记录缺少负责团队，已逐条标注并交给客户确认。演练后重新走了一次报价到订单的流程，业务字段和审批节点均能正常回显。',
      },
      {
        id: 'GJ-20261203-031',
        source: 'customer_follow_up',
        title: '远山物流｜培训安排确认',
        content:
          '客户确认下次培训由仓储和运营两组参加。已将场景拆为常规出入库、异常处理和日终核对三部分，客户将在培训前提供两张典型业务单据。',
      },
    ],
    tomorrowGoal: '收齐客户补充资料，完成第二轮导入验证，并更新培训演示数据。',
  },
  {
    id: 'daily-lin-2026-12-02',
    author: { id: 'lin', name: '林晓宁', position: '客户成功经理' },
    date: '2026-12-02',
    todayGoal: '整理客户反馈，确认海川科技上线准备的责任分工。',
    followUps: [
      {
        id: 'GJ-20261202-016',
        source: 'customer_follow_up',
        title: '海川科技｜上线准备例会',
        content:
          '客户确认由销售主管提供首批用户名单，由客服主管收集常用审批场景。我方负责整理验收清单并发给相关人员，方便下一次会议逐项确认。',
      },
    ],
    tomorrowGoal: '与实施顾问走查验收清单，并跟进客户提供的首批用户资料。',
  },
]

const people = [
  {
    key: 'lin',
    name: '林晓宁',
    position: '客户成功经理',
    customer: '海川科技',
    task: '上线验收',
    source: 'customer_follow_up',
  },
  {
    key: 'chen',
    name: '陈嘉树',
    position: '实施顾问',
    customer: '远山物流',
    task: '基础数据导入',
    source: 'implementation_ticket',
  },
  {
    key: 'zhou',
    name: '周雨彤',
    position: '技术支持工程师',
    customer: '华辰制造',
    task: '库存同步',
    source: 'service_ticket',
  },
  {
    key: 'xu',
    name: '许明远',
    position: '项目经理',
    customer: '澄海医疗',
    task: '试点流程切换',
    source: 'implementation_ticket',
  },
  {
    key: 'tang',
    name: '唐心怡',
    position: '客户顾问',
    customer: '启明商贸',
    task: '续约方案',
    source: 'customer_follow_up',
  },
  {
    key: 'he',
    name: '何书扬',
    position: '运维工程师',
    customer: '景行能源',
    task: '通知投递',
    source: 'service_ticket',
  },
  {
    key: 'jiang',
    name: '江若琳',
    position: '交付专员',
    customer: '北辰设备',
    task: '权限配置',
    source: 'implementation_ticket',
  },
  {
    key: 'luo',
    name: '罗子航',
    position: '售后工程师',
    customer: '致远电子',
    task: '报表导出',
    source: 'service_ticket',
  },
  {
    key: 'lu',
    name: '陆欣然',
    position: '客户运营专员',
    customer: '青禾食品',
    task: '培训计划',
    source: 'customer_follow_up',
  },
  {
    key: 'peng',
    name: '彭浩然',
    position: '实施工程师',
    customer: '新泽材料',
    task: '审批流程联调',
    source: 'implementation_ticket',
  },
  {
    key: 'shen',
    name: '沈知夏',
    position: '项目交付经理',
    customer: '安途连锁',
    task: '门店切换演练',
    source: 'implementation_ticket',
  },
  {
    key: 'gao',
    name: '高程远',
    position: '系统支持工程师',
    customer: '嘉宁物业',
    task: '移动端附件上传',
    source: 'service_ticket',
  },
  {
    key: 'su',
    name: '苏婉清',
    position: '商务经理',
    customer: '方舟文创',
    task: '服务扩容方案',
    source: 'customer_follow_up',
  },
  {
    key: 'fang',
    name: '方子墨',
    position: '数据交付顾问',
    customer: '锦程零售',
    task: '历史订单迁移',
    source: 'implementation_ticket',
  },
  {
    key: 'bai',
    name: '白一诺',
    position: '服务运营专员',
    customer: '麦禾餐饮',
    task: '门店反馈归档',
    source: 'customer_follow_up',
  },
] as const satisfies readonly {
  key: string
  name: string
  position: string
  customer: string
  task: string
  source: FollowUpSource
}[]

const projectNotes: Record<(typeof people)[number]['key'], string> = {
  lin: '验收涉及销售和客服两组，重点核对报表口径、账号名单与客户确认纪要。',
  chen: '本轮样本含客户、商品和仓位三类数据，先复查重复编码，再处理缺少归属团队的记录。',
  zhou: '只复查发生库存变动的仓库，分别对照重试记录、仓库映射和客户的库存台账。',
  xu: '试点从两个区域开始，旧流程保留回退路径，切换窗口由客户业务负责人确认。',
  tang: '续约保留原账号规模，新增培训单独报价，客户需要可对照的两版明细。',
  he: '通知分为站内信和邮件两路，验收记录分别保留接收时间与失败原因。',
  jiang: '按管理员、主管和普通成员分别验证读写权限，同时抽查跨组访问。',
  luo: '核对同一报表在网页和导出文件中的汇总值，并单独覆盖跨月与空数据两类情况。',
  lu: '培训划分为仓储和运营两班，客户会提供典型单据作为练习材料。',
  peng: '优先核对金额分支、代理审批和撤回重提三个场景，异常样例单独记录。',
  shen: '选取两家营业时段不同的门店，逐一检查收银交接、库存盘点和切换回退步骤。',
  gao: '用不同网络条件验证图片和文档上传，并区分文件格式、大小限制和重试提示。',
  su: '对比临时扩容和年度扩容报价，将用量预估、服务范围与续费条件分开说明。',
  fang: '历史订单按月份分批，重点校验订单号去重、退款关联和导入前后的金额汇总。',
  bai: '按门店和问题类别整理反馈，将重复问题合并，但保留原始时间和处理过程。',
}

const comparisonAuthor = 'zhou'
const latestAuthors = new Set(['lin', 'chen', comparisonAuthor])

const days = [
  {
    date: '2026-12-03',
    include: (key: string) => latestAuthors.has(key),
    comparisonLength: 'long',
    stage: '交接回访',
    goal: '确认客户能按交接材料独立操作，并收集首轮反馈。',
    record:
      '已和客户完成交接回访，现场演示了易遗漏的步骤，并记录了客户操作时遇到的疑问。暂不扩大使用范围，等本轮反馈关闭后再安排下一批。',
    tomorrowGoal: '更新交接说明，安排下一次检查。',
  },
  {
    date: '2026-12-02',
    lead: comparisonAuthor,
    comparisonLength: 'medium',
    stage: '结果确认',
    goal: '复核验证结果并确认后续安排。',
    record:
      '和客户逐项核对了本轮结果，将已确认事项和待补资料分别记入记录。客户认可当前处理方案，剩余事项已落实到责任人。',
    tomorrowGoal: '跟进待补资料，确认更新后的交付时间。',
  },
  {
    date: '2026-12-01',
    stage: '方案验证',
    goal: '按约定方案完成一轮验证，记录差异。',
    record: '按前一天确认的范围完成验证，已记录正常结果和需要复查的情况。将验证记录发给客户，并约定次日一起确认。',
    tomorrowGoal: '与客户复核验证记录，明确剩余事项。',
  },
  {
    date: '2026-11-30',
    stage: '需求核对',
    goal: '确认范围和优先级，整理待办。',
    record: '和客户确认了当前背景、期望结果及本周处理范围。双方已对优先事项达成一致，客户将补充用于验证的材料。',
    tomorrowGoal: '收集验证材料，按确认的范围推进。',
  },
  {
    date: '2026-11-29',
    include: (key: string) => !latestAuthors.has(key),
    stage: '前期摸底',
    goal: '收集现状和典型案例，准备核对需求。',
    record: '已整理客户提供的现状说明，标注了典型场景和需要确认的问题。明天会与客户一起校对清单，补齐缺失的业务背景。',
    tomorrowGoal: '复核问题清单，确认处理优先级。',
  },
]

const sourcePrefixes: Record<FollowUpSource, string> = {
  service_ticket: 'FW',
  implementation_ticket: 'SS',
  customer_follow_up: 'GJ',
}

const detailsById = new Map(detailedExamples.map((report) => [report.id, report]))

const contentShapes = [
  ['long', 'long', 'long'],
  ['short', 'short', 'short'],
  ['medium', 'medium', 'medium'],
  ['long', 'long', 'short'],
  ['short', 'long', 'long'],
  ['long', 'short', 'medium'],
  ['medium', 'long', 'short'],
  ['short', 'medium', 'long'],
  ['long', 'medium', 'short'],
] as const

const additionalSources = [
  {
    title: '操作记录与样例核对',
    content:
      '先按常规步骤走完一轮，再用边界样例复查。记录中补齐了复现条件、预期结果与实际表现；对于暂时缺少材料的情况，保留原始描述，不提前标记为已完成。',
  },
  {
    title: '客户确认纪要',
    content:
      '双方重新核对了交付范围，把本轮必须完成的事项与下一轮改进项分开记录。客户会先确认已完成部分；仍有分歧的内容由双方负责人再次确认后更新。',
  },
  {
    title: '异常复查与交接',
    content:
      '用之前记录的异常案例再次核对，保留了结果截图和对应说明。已经确认的临时处理方式一并交接给值班同事，正式结论等客户复核后补入记录。',
  },
  {
    title: '后续排期和风险复盘',
    content:
      '根据当前反馈重新整理排期，明确哪些事项可以并行推进、哪些必须等客户确认。可能影响后续安排的情况已单独列出，并为每项记录负责人和下一次检查节点。',
  },
]

// Each author has four reports, with at most one per day. Place the length comparison across two adjacent days.
export const dailyReportExamples: readonly DailyReportEntry[] = days.flatMap((day, dayIndex) => {
  const authors = people.map((person, index) => ({ ...person, index })).filter(({ key }) => day.include?.(key) ?? true)
  if (day.lead) authors.sort((a, b) => Number(b.key === day.lead) - Number(a.key === day.lead))

  return authors.map(({ key, name, position, customer, task, source, index: personIndex }) => {
    const id = `daily-${key}-${day.date}`
    const detailed = detailsById.get(id)
    if (detailed) return detailed

    const comparisonLength = key === comparisonAuthor ? day.comparisonLength : undefined
    const [todayLength, followUpLength, tomorrowLength] = comparisonLength
      ? [comparisonLength, comparisonLength, comparisonLength]
      : contentShapes[(personIndex + dayIndex * 4) % contentShapes.length]
    const project = `${customer}｜${task}`
    const note = projectNotes[key]
    const today = `推进${customer}的${task}，${day.goal}`
    const referenceDate = day.date.replaceAll('-', '')
    const referenceId = (kind: FollowUpSource, index: number) =>
      `${sourcePrefixes[kind]}-${referenceDate}-${personIndex * 10 + index + 101}`
    const followUpCount = followUpLength === 'short' ? 1 : followUpLength === 'medium' ? 2 : 3 + (personIndex % 3)
    const otherKinds = (Object.keys(sourcePrefixes) as FollowUpSource[]).filter((kind) => kind !== source)

    return {
      id,
      author: { id: key, name, position },
      date: day.date,
      todayGoal:
        todayLength === 'short'
          ? `确认${task}进展。`
          : todayLength === 'medium'
            ? `${today}${note}`
            : `${today}\n\n1. 整理上一次沟通遗留的问题，先核对影响当日交付的事项。${note}\n2. 与客户和内部执行人员逐项确认范围、负责人与完成标准。对于仍缺少材料的事项，写明替代验证方法以及需要回收的凭证。\n3. 下班前同步进展和风险；未能关闭的事项单独标注，便于次日继续跟进。`,
      followUps: [
        {
          id: referenceId(source, 0),
          source,
          title: `${project}${day.stage}`,
          content:
            followUpLength === 'short'
              ? `已完成${day.stage}，处理结果已同步。`
              : followUpLength === 'medium'
                ? `${note}${day.record}`
                : `${note}\n\n${day.record}\n\n回看相关记录后，将问题分成可当场处理、需补充资料和需二次验证三类。已办事项在原记录中补上验证依据；待办事项保留客户原始描述，并明确下一次回访的检查项。`,
        },
        ...additionalSources.slice(0, followUpCount - 1).map(({ title, content }, index) => {
          const kind = index % 3 === 2 ? source : otherKinds[index % 3]
          return {
            id: referenceId(kind, index + 1),
            source: kind,
            title: `${project}｜${title}`,
            content: followUpLength === 'long' ? `${content}\n\n当前阶段：${day.stage}。${note}` : content,
          }
        }),
      ],
      tomorrowGoal:
        tomorrowLength === 'short'
          ? '跟进剩余事项。'
          : tomorrowLength === 'medium'
            ? `${day.tomorrowGoal}同步${customer}的最新反馈并更新待办清单。`
            : `1. ${day.tomorrowGoal}先检查今日已约定的资料和反馈，未提交的逐项跟进。\n2. 针对${task}重新核对边界情况。${note}\n3. 汇总可关闭事项与仍需协作的问题，向客户送出后续安排；如果验证结果与预期不一致，补充差异说明并调整交付计划。`,
    }
  })
})

export function dailyReportExamplesThrough(date: string) {
  return dailyReportExamples.filter((report) => report.date <= date)
}

export function dailyReportReferenceExamples(date: string) {
  const dateStamp = date.replaceAll('-', '')
  return detailedExamples[0].followUps.map((entry) => ({ ...entry, id: entry.id.replace(/-\d{8}-/, `-${dateStamp}-`) }))
}
