import { describe, expect, it } from 'vitest'
import { formatWan, wanNumber, wanToYuan } from '@Shared/utils/currency'
import { entryPath, planReturn, planTabParams, validDate } from '../public/planLinks'
import { availableChild, buildPlanTree, calendarScope, currentPlan, periodKey, planGroups } from './planTree'
import { percent } from './board'
import {
  changeWork, chooseProject, entryFromPlan, initialDraft, monthlyShare, needsInput, opportunityAmountError, opportunityTarget,
  percentageOf, periodFor, planCommand, planHierarchy, planKinds, planTotals, shareOfGoal, shiftDate, sumOpportunityAmounts,
  targetStages, validGoals, validPlanAmount, withinParent, workErrors, type Plan,
} from './plans'

const period = periodFor('week', '2027-01-01')
const plan: Plan = {
  ...period, id: 'id', version: 4, opportunityCount: 1, opportunityAmount: 30_000, performanceGoal: 0.1, completedPerformance: 0.12,
  grossProfitGoal: 12_345, completedGrossProfit: -1_234.56,
  opportunities: [
    { id: 'a', name: '新商机甲', amount: 10, date: '2026-12-29' },
    { id: 'b', name: '新商机乙', amount: 20, date: '2026-12-31' },
  ],
  opportunityItems: [{ customerId: 'x', customerName: '客户甲', name: ' 扩容 ', amount: 30_000, description: ' 调研 ' }],
  projects: [
    { id: 'a', name: '推进甲', followUpDate: '2027-01-01', actualStage: null, completed: false,
      currentStage: 1, targetStage: 4, stagePath: [1, 4, 6], description: '评审' },
    { id: 'c', name: '推进丙', followUpDate: null, actualStage: 5, completed: true,
      currentStage: 3, targetStage: 5, stagePath: [1, 2, 3, 4, 5, 6], description: '报价' },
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

  it('弹窗优先建议本期或历史空缺，跨月周按周一归属，不提前建议未来周期', () => {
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
    expect(availableChild(november, '2026-11-01')).toBeUndefined()
    expect(availableChild(november, '2026-11-02')?.start).toBe('2026-11-02')
    const jan = '2026-01-01'
    const current = buildPlanTree([year, entry('quarter', jan), entry('month', jan)])!
    expect(availableChild(current.roots[0], jan)).toBeUndefined()
    expect(availableChild(current.roots[0].children[0], jan)).toBeUndefined()
    expect(availableChild(november, today)).toEqual({ kind: 'week', start: '2026-11-30', end: '2026-12-06' })
    const weeks = ['02', '09', '16', '23', '30'].map((day) => entry('week', `2026-11-${day}`))
    const full = buildPlanTree([year, q4, month, ...weeks])!.nodes.get(periodKey(month))!
    expect(availableChild(full, today)).toBeUndefined()
    expect(availableChild(full.children[0], today)).toBeUndefined()
  })

  it('按万元展示不分组、不补尾零，回填后仍精确到分', () => {
    for (const [yuan, wan] of [[0, '0'], [0.01, '0.000001'], [0.29, '0.000029'], [12_000_000, '1200'],
      [12_000_000.01, '1200.000001'], [9_999_999_999.99, '999999.999999']] as const) {
      expect(wanNumber(yuan)).toBe(wan)
      expect(formatWan(yuan)).toBe(`${wan} 万元`)
      expect(wanToYuan(wan)).toBe(yuan)
    }
  })

  it('缓存保留复盘时间，待制定不显示假零，未达标不进位到百分之百', () => {
    const summary = entryFromPlan({ ...plan, reviewedAt: 123 })
    expect(summary).toMatchObject({ reviewedAt: 123, opportunityAmount: 30_000, completedAmount: 30, completedPerformance: 0.12,
      grossProfitGoal: 12_345, completedGrossProfit: -1_234.56 })
    expect(summary).not.toHaveProperty('opportunities')
    expect(entryFromPlan({ ...plan, version: 0 })).toMatchObject({
      grossProfitGoal: 0, completedAmount: null, completedPerformance: null, completedGrossProfit: null,
    })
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
    expect(planHierarchy(period, [year, quarter, month, week])).toEqual({ existing: week, missing: undefined, parent: month })
    expect(planHierarchy(month, [year, quarter]).parent?.opportunityAmount).toBe(25)
  })

  it('按万元草稿和元单位上级目标计算占比，零基数不产生无效百分比', () => {
    expect(percentageOf('25', 1_000_000)).toBe('25')
    expect(percentageOf('0.000001', 0.03)).toBe('33.3333')
    expect(percentageOf('0', 100)).toBe('0')
    expect(percentageOf('1', 0)).toBe('')
    expect(percentageOf('0.0000001', 1)).toBe('')
    expect(percentageOf('0.01', null)).toBe('')
    expect(percentageOf('250000.00', 9_999_999_999.99)).toBe('25')
  })

  it.each(planKinds)('%s 预估毛利只接受正整数元，原样回填和提交，不回传实际毛利', (kind) => {
    const p = periodFor(kind, period.start)
    const draft = initialDraft({ ...plan, ...p, opportunityCount: 0, opportunityAmount: 0, opportunityItems: [] })
    expect(draft.grossProfitGoal).toBe('12345')
    for (const grossProfitGoal of ['', ' ', '0', '00', '-1', '+1', '1.0', '1.', '0.01', '1e2', '0x10', '1,000',
      '9999999999.0000001', '10000000000']) {
      expect(validGoals(kind, { ...draft, grossProfitGoal })).toBe(false)
    }
    for (const grossProfitGoal of ['1', '9999999999']) {
      const next = { ...draft, grossProfitGoal }
      expect(validGoals(kind, next)).toBe(true)
      const command = planCommand(p, next, plan.version)
      expect(command.grossProfitGoal).toBe(Number(grossProfitGoal))
      expect(command).not.toHaveProperty('completedGrossProfit')
    }
  })

  it('年季月分别校验业绩与商机金额，提交两个工作类别，不提交商机条目和数量', () => {
    for (const kind of ['year', 'quarter', 'month'] as const) {
      const p = periodFor(kind, period.start)
      const record = { ...plan, ...p, opportunityAmount: 235.12, performanceGoal: 80.5, opportunityCount: 0, opportunityItems: [] }
      const draft = initialDraft(record)
      expect(draft).toMatchObject({ performanceGoal: '0.00805', opportunityAmount: '0.023512' })
      expect(validGoals(kind, draft)).toBe(true)
      expect(validGoals(kind, { ...draft, performanceGoal: '' })).toBe(false)
      expect(validGoals(kind, { ...draft, opportunityAmount: '3.1415926' })).toBe(false)
      expect(validGoals(kind, { ...draft, performanceGoal: '0', opportunityAmount: '0' })).toBe(true)
      expect(planCommand(p, { ...draft, performanceGoal: '0.000001', opportunityAmount: '999999.999999' }, record.version))
        .toMatchObject({ performanceGoal: 0.01, opportunityAmount: 9_999_999_999.99 })
      expect(planTotals(record).opportunities.amountGoal).toBe(235.12)
      expect(entryFromPlan(record)).toMatchObject({
        performanceGoal: 80.5, completedPerformance: 0.12, opportunityAmount: 235.12, completedAmount: 30,
      })
      expect(planTotals({ ...record, opportunityAmount: 0 }).opportunities.amountGoal).toBe(0)
      const command = planCommand(p, { ...draft, opportunityItems: plan.opportunityItems }, 1)
      expect(command).toEqual({ kind, date: p.start, version: 1, performanceGoal: 80.5, grossProfitGoal: 12_345, opportunityAmount: 235.12,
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

  it('个人看板为默认入口，两个看板只传递有效选周，计划管理不带入看板日期', () => {
    expect(planTabParams('personal', null).toString()).toBe('')
    expect(planTabParams('team', '2027-02-29').toString()).toBe('tab=team')
    expect(planTabParams('team', period.start).toString()).toBe('tab=team&date=2026-12-28')
    expect(planTabParams('personal', period.start).toString()).toBe('date=2026-12-28')
    expect(planTabParams('weekly-monthly', period.start).toString()).toBe('tab=weekly-monthly')
  })

  it('明细只返回市场计划的有效周期，拒绝旧入口和任意目标地址', () => {
    expect(planReturn({ workspace: '/marketing', ...period })).toBe('/marketing?tab=weekly-monthly&kind=week&date=2026-12-28')
    expect(planReturn({ workspace: '/projects/plans', ...period })).toBeUndefined()
    expect(planReturn({ workspace: '//example.com', ...period })).toBeUndefined()
    expect(planReturn({ workspace: '/marketing', ...period, kind: 'day' })).toBeUndefined()
    expect(planReturn({ workspace: '/marketing', ...period, start: '2026-12-28&redirect=elsewhere' })).toBeUndefined()
  })

  it('年季月周预建后均待制定，首次保存带版本零，业绩和商机的零目标正常回填', () => {
    expect(entryPath(period, true)).toBe('/marketing?tab=weekly-monthly&create=week&date=2026-12-28')
    expect(entryPath(period)).toBe('/marketing?tab=weekly-monthly&kind=week&date=2026-12-28')
    const blank = { ...plan, version: 0, opportunityCount: 0, opportunityAmount: 0, performanceGoal: 0,
      completedPerformance: null, grossProfitGoal: 0, completedGrossProfit: null, projects: [], opportunityItems: [], breakthroughs: [] }
    const saved = { ...blank, version: 1, completedPerformance: 0, grossProfitGoal: 1, completedGrossProfit: 0 }
    for (const kind of planKinds) {
      const pending = { ...blank, ...periodFor(kind, period.start) }
      expect(needsInput(pending)).toBe(true)
      expect(initialDraft(pending)).toMatchObject({ performanceGoal: '', grossProfitGoal: '', opportunityAmount: '' })
      expect(entryFromPlan(pending)).toMatchObject({ completedAmount: null, completedPerformance: null, grossProfitGoal: 0, completedGrossProfit: null })
      const draft = initialDraft({ ...saved, ...periodFor(kind, period.start) })
      expect(draft).toMatchObject({ performanceGoal: '0', grossProfitGoal: '1', opportunityAmount: kind === 'week' ? '' : '0' })
      expect(planCommand(pending, draft, pending.version)).toMatchObject({ version: 0, performanceGoal: 0, grossProfitGoal: 1 })
    }
    expect(needsInput(saved)).toBe(false)
    expect(entryFromPlan(saved)).toMatchObject({ completedAmount: 30, completedPerformance: 0, completedGrossProfit: 0 })
    expect(initialDraft(saved).performanceGoal).toBe('0')
    expect(validGoals('week', initialDraft(saved))).toBe(true)
    expect(opportunityTarget(saved)).toBe(0)
    expect(sumOpportunityAmounts(initialDraft(saved).opportunityItems)).toBe(0)
    const command = planCommand(period, initialDraft(saved), blank.version)
    expect(command).toMatchObject({ version: 0, performanceGoal: 0, opportunityItems: [] })
    expect(command).not.toHaveProperty('opportunityAmount')
  })

  it('周商机数量、金额目标与实际分别统计，独立的赢单业绩不参与商机计算', () => {
    const totals = planTotals(plan)
    expect(opportunityTarget(plan)).toBe(30_000)
    expect(totals).toEqual({
      opportunities: { count: 2, goal: 1, amount: 30, amountGoal: 30_000 },
      projects: { count: 1, goal: 2 },
      breakthroughs: { count: 1, goal: 2 },
    })
    expect(percent(totals.opportunities, 2)).toBe(200)
    expect(monthlyShare(totals.opportunities.amount, 80)).toEqual({ rate: 37.5, text: '37.5%' })
    expect(planTotals({ ...plan, performanceGoal: 0, completedPerformance: 500 })).toEqual(totals)
  })

  it('来源商机缺少金额时仍计入数量，目录和计划只合计已知金额', () => {
    const missing = { id: 'source', name: '来源项目', amount: null, date: period.start }
    const current = { ...plan, opportunities: [...plan.opportunities, missing] }
    expect(planTotals(current).opportunities).toEqual({ count: 3, goal: 1, amount: 30, amountGoal: 30_000 })
    expect(entryFromPlan(current).completedAmount).toBe(30)
    expect(missing.amount).toBeNull()
  })

  it('业绩目标允许显式为零，实际金额可超出单项目上限，月目标为零时不计算占比', () => {
    for (const amount of ['', '1.0000001', '-1', '1e2', '1000000', ' ', '.']) expect(validPlanAmount(amount)).toBe(false)
    for (const amount of ['0', '0.000001', '.5', '1.', '999999.999999']) expect(validPlanAmount(amount)).toBe(true)
    expect(shareOfGoal(10000000000, 5000000000)).toBe('200')
    expect(shareOfGoal(30, 0)).toBe('')
    expect(shareOfGoal(0, 30)).toBe('0')
    expect(monthlyShare(30, 0)).toEqual({ rate: null, text: '—' })
    expect(monthlyShare(30, null)).toEqual({ rate: null, text: '—' })
    expect(monthlyShare(0, 30)).toEqual({ rate: 0, text: '0%' })
    expect(monthlyShare(1, 9_999_999_999.99)).toEqual({ rate: 0, text: '<0.0001%' })
  })

  it('项目以完成标记而非跟进日期计数，关键人以成功日期计数', () => {
    const [incomplete, completed] = plan.projects
    expect(planTotals({ ...plan, projects: [incomplete] }).projects.count).toBe(0)
    expect(planTotals({ ...plan, projects: [completed] }).projects.count).toBe(1)
    expect(planTotals({ ...plan, breakthroughs: [plan.breakthroughs[1]] }).breakthroughs.count).toBe(0)
  })

  it('未完结项目、目标阶段和描述均必填，阶段可选当前及以后，禁止重复添加', () => {
    const [simple, standard] = plan.projects
    expect(targetStages(simple)).toEqual([1, 4, 6, 7])
    expect(targetStages(standard)).toEqual([3, 4, 5, 6, 7])
    expect(targetStages({ ...simple, currentStage: 4 })).toEqual([4, 6, 7])
    for (const project of [simple, standard]) {
      const closing = { ...project, currentStage: 6 }
      expect(targetStages(closing)).toEqual([6, 7])
      expect(targetStages({ ...project, currentStage: 7 })).toEqual([])
      for (const targetStage of [5, 6, 7, 8]) {
        expect(workErrors({ ...closing, targetStage }, [], 0).stage).toBe(targetStage !== 6 && targetStage !== 7)
      }
    }
    expect(workErrors({ ...simple, id: '', targetStage: 0, description: ' ' }, [], 0))
      .toMatchObject({ project: true, stage: true, description: true })
    expect(workErrors(simple, plan.projects, 0)).toMatchObject({ duplicate: false, stage: false })
    expect(workErrors({ ...simple, targetStage: 2 }, plan.projects, 1)).toMatchObject({ duplicate: true, stage: true })
    expect(workErrors({ ...standard, targetStage: 3 }, [], 0).stage).toBe(false)
    expect(workErrors({ ...standard, targetStage: 2 }, [], 0).stage).toBe(true)
  })

  it('保留首次阶段快照，只有同次编辑移除已保存项目再添加才按实时阶段重新开始', () => {
    const draft = initialDraft(plan)
    const [saved] = draft.projects
    const live = { id: saved.id, name: saved.name, currentStage: 6, stagePath: [1, 2, 3, 4, 5, 6] }
    expect(chooseProject(live, saved, draft.projects, draft.projects)).toEqual(saved)
    const removed = changeWork(draft, saved, 0, true)
    const added = chooseProject(live, saved, removed.projects, draft.projects)
    expect(added).toMatchObject({ ...live, restart: true, targetStage: 0 })
    const next = changeWork(removed, { ...added, targetStage: 7 }, 1)
    expect(chooseProject(live, next.projects[1], next.projects, draft.projects)).toEqual(next.projects[1])
    expect(chooseProject({ ...live, id: 'new' }, added, next.projects, draft.projects)).not.toHaveProperty('restart')
    expect(chooseProject(live, added, [], [])).not.toHaveProperty('restart')
    expect(planCommand(period, next, plan.version).projects).toEqual([
      { id: 'c', currentStage: 3, targetStage: 5, description: '报价' },
      { id: 'a', currentStage: 6, targetStage: 7, description: '评审', restart: true },
    ])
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
    expect(updated.projects).toBe(draft.projects)
    expect(updated.projects[0]).not.toHaveProperty('completed')
    expect(updated.projects[0]).not.toHaveProperty('actualStage')
    expect(updated.projects[0]).not.toHaveProperty('followUpDate')
    expect(updated.breakthroughs[0]).not.toHaveProperty('followUpDate')
    expect(plan.opportunityItems).toHaveLength(1)
  })

  it('周商机与年季月同样允许六位小数万元，编辑替换原金额，新增按分限制合计', () => {
    const items = plan.opportunityItems
    for (const raw of ['', ' ']) expect(opportunityAmountError(raw, items, 1)).toBe('required')
    for (const raw of ['-1', '+1', '0.0000001', '1e2', '0x10', '1,000', '1000000']) {
      expect(opportunityAmountError(raw, items, 1)).toBe('invalid')
    }
    for (const raw of ['0', '.5', '1.', '0.000001', '999999.999999']) {
      expect(opportunityAmountError(raw, items, 0)).toBeUndefined()
    }
    expect(opportunityAmountError('999996.999999', items, 1)).toBeUndefined()
    expect(opportunityAmountError('999997', items, 1)).toBe('total')
  })

  it('商机目标与实际都按分累加，不把浮点尾差带入提交、列表或月目标占比', () => {
    const amounts = [0.1, 0.2, 0.29]
    const opportunityItems = amounts.map((amount) => ({ ...plan.opportunityItems[0], amount }))
    const opportunities = amounts.map((amount) => ({ ...plan.opportunities[0], amount }))
    const draft = { ...initialDraft(plan), opportunityItems }
    expect(validGoals('week', draft)).toBe(true)
    expect(sumOpportunityAmounts(opportunityItems)).toBe(0.59)
    expect(planCommand(period, draft, plan.version)).toMatchObject({ opportunityItems: amounts.map((amount) => ({ amount })) })
    const current = { ...plan, opportunities }
    expect(entryFromPlan(current).completedAmount).toBe(0.59)
    expect(monthlyShare(planTotals(current).opportunities.amount, 1.18).text).toBe('50%')
  })

  it('周草稿增改删除只改变目标合计，零金额可提交；明细金额按元校验并防止合计越界', () => {
    const draft = initialDraft(plan)
    const [item] = draft.opportunityItems
    expect(draft.performanceGoal).toBe('0.00001')
    expect(validGoals('week', { ...draft, performanceGoal: '0.0000001' })).toBe(false)
    const added = changeWork(draft, { ...item, name: '二期', amount: wanToYuan('4') }, 1)
    expect(sumOpportunityAmounts(added.opportunityItems)).toBe(70_000)
    const edited = changeWork(added, { ...item, amount: 0 }, 0)
    expect(sumOpportunityAmounts(edited.opportunityItems)).toBe(40_000)
    const removed = changeWork(edited, edited.opportunityItems[1], 1, true)
    expect(sumOpportunityAmounts(removed.opportunityItems)).toBe(0)
    expect(validGoals('week', removed)).toBe(true)
    expect(planCommand(period, removed, plan.version)).toMatchObject({ opportunityItems: [{ amount: 0 }] })
    expect(validGoals('week', changeWork(draft, { ...item, amount: 9_999_969_999.99 }, 1))).toBe(true)
    for (const amount of [-0.01, 0.001, 9_999_970_000]) {
      expect(validGoals('week', changeWork(draft, { ...item, amount }, 1))).toBe(false)
    }
    expect(sumOpportunityAmounts(plan.opportunities)).toBe(30)
    expect(item.amount).toBe(30_000)
  })

  it('周计划只提交元单位明细、业绩、预估毛利和工作安排，不回传目标合计、统计值和跟进进度', () => {
    expect(planCommand(period, { ...initialDraft(plan), opportunityAmount: '123' }, plan.version)).toEqual({
      kind: 'week', date: period.start, version: 4, performanceGoal: 0.1, grossProfitGoal: 12_345,
      opportunityItems: [{ customerId: 'x', name: '扩容', amount: 30_000, description: '调研' }],
      projects: [{ id: 'a', currentStage: 1, targetStage: 4, description: '评审' }, { id: 'c', currentStage: 3, targetStage: 5, description: '报价' }],
      breakthroughs: [{ customerId: 'x', contactIds: ['b', 'a'], description: '拜访' }, { customerId: 'y', contactIds: ['c'], description: '回访' }],
    })
  })
})
