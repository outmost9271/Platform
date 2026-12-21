import { describe, expect, it } from 'vitest'
import { entryPath, planReturn, validDate } from '../public/planLinks'
import { availableChild, buildPlanTree, calendarScope, currentPlan, periodKey, planGroups, planMoney } from './planTree'
import { percent } from './board'
import {
  validGoals, entryFromPlan, initialDraft, needsInput, percentageOf, periodFor, planCommand, planHierarchy,
  changeWork, monthlyShare, planTotals, shareOfGoal, shiftDate, targetStages, validPlanAmount, withinParent, workErrors, type Plan,
} from './plans'

const period = periodFor('week', '2027-01-01')
const plan: Plan = {
  ...period, id: 'id', version: 4, opportunityCount: 1, opportunityAmount: 0, performanceGoal: 0.1, completedPerformance: 0.12,
  opportunities: [
    { id: 'a', name: '新商机甲', amount: 10, date: '2026-12-29' },
    { id: 'b', name: '新商机乙', amount: 20, date: '2026-12-31' },
  ],
  opportunityItems: [{ customerId: 'x', customerName: '客户甲', name: ' 扩容 ', description: ' 调研 ' }],
  projects: [
    { id: 'a', name: '推进甲', followUpDate: '2027-01-01', currentStage: 1, targetStage: 4, stagePath: [1, 4], description: '评审' },
    { id: 'c', name: '推进丙', followUpDate: null, currentStage: 3, targetStage: 5, stagePath: [1, 2, 3, 4, 5], description: '报价' },
  ],
  breakthroughs: [
    { customerId: 'x', customerName: '客户甲', contacts: [{ id: 'b', name: '王工' }, { id: 'a', name: '张工' }], description: ' 拜访 ', followUpDate: '2027-01-02' },
    { customerId: 'y', customerName: '客户乙', contacts: [{ id: 'c', name: '李工' }], description: '回访', followUpDate: null },
  ],
}

describe('计划管理层级', () => {
  const entry = (kind: Plan['kind'], date: string) => ({ ...entryFromPlan(plan), ...periodFor(kind, date), id: `${kind}-${date}` })

  it('按年度倒序、年内正序排列直属下级；定位优先本周，没有本周时逐级回退', () => {
    const today = '2024-01-15'
    const tree = buildPlanTree([
      entry('week', '2024-01-15'), entry('quarter', '2024-07-01'), entry('year', '2023-01-01'),
      entry('month', '2024-02-01'), entry('week', '2024-01-01'), entry('quarter', '2024-01-01'),
      entry('year', '2024-01-01'), entry('month', '2024-01-01'), entry('quarter', '2023-01-01'),
    ])!
    expect(planGroups(tree.roots, 'all', today).map(({ rows }) => rows.map((n) => n.key))).toEqual([
      ['year:2024-01-01', 'year:2023-01-01'], ['quarter:2024-01-01', 'quarter:2024-07-01', 'quarter:2023-01-01'],
      ['month:2024-01-01', 'month:2024-02-01'], ['week:2024-01-01', 'week:2024-01-15'],
    ])
    const week = currentPlan(tree.nodes, today)!
    expect(week.key).toBe('week:2024-01-15')
    expect(calendarScope(week).children.map((n) => n.key)).toEqual(['week:2024-01-01', 'week:2024-01-15'])
    expect(currentPlan(tree.nodes, '2024-02-01')?.key).toBe('month:2024-02-01')
    expect(currentPlan(tree.nodes, '2024-03-31')?.key).toBe('quarter:2024-01-01')
    expect(currentPlan(tree.nodes, '2024-04-01')?.key).toBe('year:2024-01-01')
    expect(currentPlan(tree.nodes, '2025-01-01')).toBeUndefined()
  })

  it('跨年周归入周一所在月，只接受完整且不重复的已建计划层级', () => {
    const week = entry('week', '2027-01-01')
    const year = entry('year', '2026-01-01')
    const quarter = entry('quarter', '2026-10-01')
    const month = entry('month', '2026-12-01')
    const tree = buildPlanTree([week, month, year, quarter])!
    expect(tree.nodes.get(periodKey(week))?.ancestors.map((n) => n.entry)).toEqual([year, quarter, month])
    expect(tree.nodes.size).toBe(4)
    const nextYear = buildPlanTree([week, month, year, quarter, entry('year', '2027-01-01')])!
    expect(calendarScope(currentPlan(nextYear.nodes, '2027-01-01')!).entry).toBe(month)
    expect(buildPlanTree([week, year, quarter])).toBeNull()
    expect(buildPlanTree([year, month])).toBeNull()
    expect(buildPlanTree([year, year])).toBeNull()
  })

  it('新建下级优先本期，否则取首个空缺；首个周一、第五周和已建满的父级均不越界', () => {
    const year = entry('year', '2026-01-01')
    const q4 = entry('quarter', '2026-10-01')
    const month = entry('month', '2026-11-01')
    const today = '2026-11-30'
    expect(availableChild(buildPlanTree([year])!.roots[0], today)?.start).toBe(q4.start)
    const tree = buildPlanTree([year, q4, month])!
    expect(availableChild(tree.roots[0], today)?.start).toBe('2026-01-01')
    expect(availableChild(tree.nodes.get(periodKey(q4))!, today)?.start).toBe('2026-10-01')
    const november = tree.nodes.get(periodKey(month))!
    expect(withinParent(periodFor('week', '2026-11-01'), month)).toBe(false)
    expect(withinParent(periodFor('week', '2026-12-06'), month)).toBe(true)
    expect(withinParent(periodFor('week', '2026-12-07'), month)).toBe(false)
    expect(withinParent(month, year)).toBe(false)
    expect(withinParent(month, q4)).toBe(true)
    expect(withinParent(periodFor('quarter', '2027-01-01'), year)).toBe(false)
    expect(availableChild(november, '2026-11-01')?.start).toBe('2026-11-02')
    expect(availableChild(november, today)).toEqual({ kind: 'week', start: '2026-11-30', end: '2026-12-06' })
    const weeks = ['02', '09', '16', '23', '30'].map((day) => entry('week', `2026-11-${day}`))
    const full = buildPlanTree([year, q4, month, ...weeks])!.nodes.get(periodKey(month))!
    expect(availableChild(full, today)).toBeUndefined()
    expect(availableChild(full.children[0], today)).toBeUndefined()
  })

  it('缓存只保存各期实绩摘要，待填写不显示假零；万元简写不丢分，未达标不进位到百分之百', () => {
    const summary = entryFromPlan(plan)
    expect(summary).toMatchObject({ completedAmount: 30, completedPerformance: 0.12 })
    expect(summary).not.toHaveProperty('opportunities')
    expect(entryFromPlan({ ...plan, version: 0 })).toMatchObject({ completedAmount: null, completedPerformance: null })
    expect(planMoney(12000000, true)).toBe('1,200 万')
    expect(planMoney(12000000.01, true)).toBe('¥12,000,000.01')
    expect(percent({ count: 860, goal: 1200 }, 2)).toBe(71.67)
    expect(percent({ count: 999999, goal: 1000000 }, 2)).toBe(99.99)
    expect(percent({ count: 110, goal: 100 }, 2)).toBe(110)
    expect(percent({ count: 12, goal: 0 }, 2)).toBeNull()
  })
})

describe('市场计划管理', () => {
  it('年、季按自然周期划分，闰年和跨年翻页不串季度', () => {
    expect(periodFor('year', '2028-02-29')).toEqual({ kind: 'year', start: '2028-01-01', end: '2028-12-31' })
    expect(periodFor('quarter', '2028-02-29')).toEqual({ kind: 'quarter', start: '2028-01-01', end: '2028-03-31' })
    expect(periodFor('quarter', '2028-04-01')).toEqual({ kind: 'quarter', start: '2028-04-01', end: '2028-06-30' })
    expect(shiftDate('quarter', '2028-10-01', 1)).toBe('2029-01-01')
    expect(shiftDate('year', '2028-02-29', -1)).toBe('2027-02-28')
  })

  it('跨年周从周一找完整上级链，不以次年或其他季度替代，零金额也代表已创建', () => {
    const week = entryFromPlan(plan)
    const year = { ...week, ...periodFor('year', period.start), opportunityAmount: 100 }
    const quarter = { ...week, ...periodFor('quarter', period.start), opportunityAmount: 25 }
    const month = { ...week, ...periodFor('month', period.start), opportunityAmount: 0 }
    expect(planHierarchy(year, []).missing).toBeUndefined()
    expect(planHierarchy(quarter, []).missing).toMatchObject({ kind: 'year', start: '2026-01-01' })
    expect(planHierarchy(period, [{ ...year, start: '2027-01-01' }]).missing?.kind).toBe('year')
    expect(planHierarchy(period, [year, { ...quarter, start: '2026-07-01' }]).missing).toMatchObject({ kind: 'quarter', start: '2026-10-01' })
    expect(planHierarchy(period, [year, quarter]).missing).toMatchObject({ kind: 'month', start: '2026-12-01' })
    expect(planHierarchy(period, [year, quarter, month, week])).toEqual({ existing: week, missing: undefined, parentAmount: 0 })
    expect(planHierarchy(month, [year, quarter]).parentAmount).toBe(25)
  })

  it('只按已填写的商机金额计算上级占比，零基数不产生无效百分比', () => {
    expect(percentageOf('25', 100)).toBe('25')
    expect(percentageOf('1', 3)).toBe('33.3333')
    expect(percentageOf('0', 100)).toBe('0')
    expect(percentageOf('1', 0)).toBe('')
    expect(percentageOf('0.001', 1)).toBe('')
    expect(percentageOf('0.01', null)).toBe('')
    expect(percentageOf('2500000000.00', 9999999999.99)).toBe('25')
  })

  it('年季月分别校验业绩与商机金额，提交两个工作类别，不提交商机条目和数量', () => {
    for (const kind of ['year', 'quarter', 'month'] as const) {
      const p = periodFor(kind, period.start)
      const record = { ...plan, ...p, opportunityAmount: 235.12, performanceGoal: 80.5, opportunityCount: 0, opportunityItems: [] }
      const draft = initialDraft(record)
      expect(validGoals(kind, draft)).toBe(true)
      expect(validGoals(kind, { ...draft, performanceGoal: '' })).toBe(false)
      expect(validGoals(kind, { ...draft, opportunityAmount: '3.141' })).toBe(false)
      expect(validGoals(kind, { ...draft, performanceGoal: '0', opportunityAmount: '0' })).toBe(true)
      expect(planTotals(record).opportunities.amountGoal).toBe(235.12)
      expect(entryFromPlan(record)).toMatchObject({
        performanceGoal: 80.5, completedPerformance: 0.12, opportunityAmount: 235.12, completedAmount: 30,
      })
      expect(planTotals({ ...record, opportunityAmount: 0 }).opportunities.amountGoal).toBe(0)
      const command = planCommand(p, { ...draft, opportunityItems: plan.opportunityItems }, 1)
      expect(command).toEqual({ kind, date: p.start, version: 1, performanceGoal: 80.5, opportunityAmount: 235.12,
        projects: [{ id: 'a', currentStage: 1, targetStage: 4, description: '评审' }, { id: 'c', currentStage: 3, targetStage: 5, description: '报价' }],
        breakthroughs: [{ customerId: 'x', contactIds: ['b', 'a'], description: '拜访' }, { customerId: 'y', contactIds: ['c'], description: '回访' }] })
      expect(planReturn({ workspace: '/marketing', ...p })).toBe(`/marketing?tab=weekly-monthly&kind=${kind}&date=${p.start}`)
    }
  })

  it('自然周跨年，闰月和月底切换不跳月，非法地址日期不参与查询', () => {
    expect(period).toEqual({ kind: 'week', start: '2026-12-28', end: '2027-01-03' })
    expect(periodFor('week', '2027-01-03')).toEqual(period)
    expect(periodFor('week', shiftDate('week', '2027-01-03', 1)).start).toBe('2027-01-04')
    expect(periodFor('month', shiftDate('month', '2028-01-31', 1))).toEqual({ kind: 'month', start: '2028-02-01', end: '2028-02-29' })
    expect(validDate('2027-02-29')).toBe(false)
    expect(validDate('2028-02-29')).toBe(true)
  })

  it('明细只返回市场计划的有效周期，拒绝旧入口和任意目标地址', () => {
    expect(planReturn({ workspace: '/marketing', ...period })).toBe('/marketing?tab=weekly-monthly&kind=week&date=2026-12-28')
    expect(planReturn({ workspace: '/projects/plans', ...period })).toBeUndefined()
    expect(planReturn({ workspace: '//example.com', ...period })).toBeUndefined()
    expect(planReturn({ workspace: '/marketing', ...period, kind: 'day' })).toBeUndefined()
    expect(planReturn({ workspace: '/marketing', ...period, start: '2026-12-28&redirect=elsewhere' })).toBeUndefined()
  })

  it('新建只定位周期，待填写和明确保存的零目标有不同显示，首次填报带版本零', () => {
    expect(entryPath(period, true)).toBe('/marketing?tab=weekly-monthly&create=week&date=2026-12-28')
    expect(entryPath(period)).toBe('/marketing?tab=weekly-monthly&kind=week&date=2026-12-28')
    const blank = { ...plan, version: 0, opportunityCount: 0, opportunityAmount: 0, performanceGoal: 0,
      completedPerformance: null, projects: [], opportunityItems: [], breakthroughs: [] }
    expect(needsInput(blank)).toBe(true)
    expect(initialDraft(blank).performanceGoal).toBe('')
    const saved = { ...blank, version: 1, completedPerformance: 0 }
    expect(needsInput(saved)).toBe(false)
    expect(entryFromPlan(saved)).toMatchObject({ completedAmount: 30, completedPerformance: 0 })
    expect(initialDraft(saved).performanceGoal).toBe('0')
    expect(validGoals('week', initialDraft(saved))).toBe(true)
    expect(planCommand(period, initialDraft(saved), blank.version)).toMatchObject({ version: 0, performanceGoal: 0 })
  })

  it('周商机只比较数量，金额占月商机目标，独立的赢单业绩不参与商机计算', () => {
    const totals = planTotals(plan)
    expect(totals).toEqual({
      opportunities: { count: 2, goal: 1, amount: 30, amountGoal: null },
      projects: { count: 1, goal: 2 },
      breakthroughs: { count: 1, goal: 2 },
    })
    expect(percent(totals.opportunities, 2)).toBe(200)
    expect(monthlyShare(totals.opportunities.amount, 80)).toEqual({ rate: 37.5, text: '37.5%' })
    expect(planTotals({ ...plan, performanceGoal: 0, completedPerformance: 500 })).toEqual(totals)
  })

  it('业绩目标允许显式为零，实际金额可超出单项目上限，月目标为零时不计算占比', () => {
    for (const amount of ['', '1.001', '-1', '1e2', '10000000000', ' ']) expect(validPlanAmount(amount)).toBe(false)
    for (const amount of ['0', '9999999999.99']) expect(validPlanAmount(amount)).toBe(true)
    expect(shareOfGoal(10000000000, 5000000000)).toBe('200')
    expect(shareOfGoal(30, 0)).toBe('')
    expect(shareOfGoal(0, 30)).toBe('0')
    expect(monthlyShare(30, 0)).toEqual({ rate: null, text: '—' })
    expect(monthlyShare(30, null)).toEqual({ rate: null, text: '—' })
    expect(monthlyShare(0, 30)).toEqual({ rate: 0, text: '0%' })
    expect(monthlyShare(1, 9_999_999_999.99)).toEqual({ rate: 0, text: '<0.0001%' })
  })

  it('项目只能选本流程后续阶段或完结，编辑不与自身冲突，禁止重复添加', () => {
    const [simple, standard] = plan.projects
    expect(targetStages(simple)).toEqual([4, 6])
    expect(targetStages(standard)).toEqual([4, 5, 6])
    expect(targetStages({ ...simple, currentStage: 4 })).toEqual([6])
    expect(workErrors(simple, plan.projects, 0)).toMatchObject({ duplicate: false, stage: false })
    expect(workErrors({ ...simple, targetStage: 2 }, plan.projects, 1)).toMatchObject({ duplicate: true, stage: true })
    expect(workErrors({ ...standard, targetStage: 3 }, [], 0).stage).toBe(true)
  })

  it('明细校验必填字段，增改移除不改变原计划或其他类别', () => {
    const draft = initialDraft(plan)
    const item = { ...plan.opportunityItems[0], name: ' 新商机 ' }
    expect(workErrors({ ...item, customerId: '', name: ' ', description: ' ' }, [], 0))
      .toMatchObject({ customer: true, name: true, description: true })
    expect(workErrors({ ...plan.breakthroughs[0], contacts: [] }, [], 0).contacts).toBe(true)
    const added = changeWork(draft, item, 1)
    const updated = changeWork(added, { ...item, name: '改名' }, 0)
    expect(added.opportunityItems).toHaveLength(2)
    expect(updated.opportunityItems[0].name).toBe('改名')
    expect(changeWork(updated, item, 0, true).opportunityItems).toEqual([item])
    expect(updated.projects).toEqual(plan.projects)
    expect(plan.opportunityItems).toHaveLength(1)
  })

  it('只提交业绩目标、工作安排和阶段校验值，不回传统计值、联系人姓名和跟进进度', () => {
    expect(planCommand(period, initialDraft(plan), plan.version)).toEqual({
      kind: 'week', date: period.start, version: 4, performanceGoal: 0.1,
      opportunityItems: [{ customerId: 'x', name: '扩容', description: '调研' }],
      projects: [{ id: 'a', currentStage: 1, targetStage: 4, description: '评审' }, { id: 'c', currentStage: 3, targetStage: 5, description: '报价' }],
      breakthroughs: [{ customerId: 'x', contactIds: ['b', 'a'], description: '拜访' }, { customerId: 'y', contactIds: ['c'], description: '回访' }],
    })
  })
})
