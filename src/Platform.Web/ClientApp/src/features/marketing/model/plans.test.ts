import { describe, expect, it } from 'vitest'
import { entryPath, planReturn, validDate } from '../public/planLinks'
import { availableChild, buildPlanTree, currentPath, periodKey, planMoney, visiblePlans } from './planTree'
import { percent } from './board'
import {
  amountCommand, amountFromPercentage, entryFromPlan, initialDraft, needsInput, parsePerformanceTarget, percentageOf,
  periodFor, planCommand, planHierarchy, planTotals, shiftDate, validateDraft, withinParent, type Plan,
} from './plans'

const period = periodFor('week', '2027-01-01')
const plan: Plan = {
  ...period, id: 'id', version: 4, opportunityCount: 1, opportunityAmount: 0.1,
  performanceTarget: 1800, completedPerformance: 2350.75,
  opportunities: [
    { id: 'a', name: '新商机甲', amount: 10, date: '2026-12-29' },
    { id: 'b', name: '新商机乙', amount: 20, date: '2026-12-31' },
  ],
  projects: [
    { id: 'a', name: '推进甲', followUpDate: '2027-01-01' },
    { id: 'c', name: '推进丙', followUpDate: null },
  ],
  channels: [
    { id: 'd', name: '渠道甲', deleted: false, followUpDate: '2026-12-28' },
    { id: 'e', name: '渠道乙', deleted: true, followUpDate: null },
  ],
  tasks: [{ title: '已完成', completed: true }, { title: '待办', completed: false }],
}

describe('计划管理层级', () => {
  const entry = (kind: Plan['kind'], date: string) => ({ ...entryFromPlan(plan), ...periodFor(kind, date), id: `${kind}-${date}` })

  it('无序记录按年倒序、年内正序；折叠隐藏整枝，不拆分同日起始的各级', () => {
    const today = '2024-01-15'
    const tree = buildPlanTree([
      entry('week', '2024-01-15'), entry('quarter', '2024-07-01'), entry('year', '2023-01-01'),
      entry('month', '2024-02-01'), entry('week', '2024-01-01'), entry('quarter', '2024-01-01'),
      entry('year', '2024-01-01'), entry('month', '2024-01-01'), entry('quarter', '2023-01-01'),
    ])!
    const rows = (keys: string[]) => visiblePlans(tree.roots, new Set(keys)).map((n) => n.key)
    const current = currentPath(today).slice(0, 3)
    expect(rows([])).toEqual(['year:2024-01-01', 'year:2023-01-01'])
    expect(rows(current)).toEqual(['year:2024-01-01', 'quarter:2024-01-01', 'month:2024-01-01',
      'week:2024-01-01', 'week:2024-01-15', 'month:2024-02-01', 'quarter:2024-07-01', 'year:2023-01-01'])
    expect(rows(tree.branches).at(-1)).toBe('quarter:2023-01-01')
    expect(rows([current[0], current[2]])).toEqual(['year:2024-01-01', 'quarter:2024-01-01', 'quarter:2024-07-01', 'year:2023-01-01'])
  })

  it('跨年周归入周一所在月，只接受完整且不重复的已建计划层级', () => {
    const week = entry('week', '2027-01-01')
    const year = entry('year', '2026-01-01')
    const quarter = entry('quarter', '2026-10-01')
    const month = entry('month', '2026-12-01')
    const tree = buildPlanTree([week, month, year, quarter])!
    expect(tree.nodes.get(periodKey(week))?.ancestors.map((n) => n.entry)).toEqual([year, quarter, month])
    expect(tree.nodes.size).toBe(4)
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
    expect(summary).toMatchObject({ completedAmount: 30, performanceTarget: 1800, completedPerformance: 2350.75 })
    expect(summary).not.toHaveProperty('opportunities')
    expect(entryFromPlan({ ...plan, completedPerformance: 0 }).completedPerformance).toBe(0)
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

  it('金额和上级占比双向换算，金额按分四舍五入，零基数不产生无效百分比', () => {
    expect(percentageOf('25', 100)).toBe('25')
    expect(percentageOf('1', 3)).toBe('33.3333')
    expect(percentageOf('0', 100)).toBe('0')
    expect(percentageOf('1', 0)).toBe('')
    expect(percentageOf('0.001', 1)).toBe('')
    expect(amountFromPercentage('33.3333', 3)).toBe('1.00')
    expect(amountFromPercentage('50', 0.01)).toBe('0.01')
    expect(amountFromPercentage('25', 9999999999.99)).toBe('2500000000.00')
    expect(amountFromPercentage('.5', 100)).toBe('0.50')
    expect(amountFromPercentage('10', 0)).toBe('')
    expect(amountFromPercentage('10', null)).toBe('')
    for (const input of ['', '-1', '0.00001', '1e2', '25%']) expect(amountFromPercentage(input, 100)).toBe('')
  })

  it('业绩目标只接受范围内的正整数，支持正确的千分位，不容错改写非法输入', () => {
    expect(parsePerformanceTarget('1')).toBe(1)
    expect(parsePerformanceTarget(' 12,345 ')).toBe(12345)
    expect(parsePerformanceTarget('9999999999')).toBe(9_999_999_999)
    expect(parsePerformanceTarget('9,999,999,999')).toBe(9_999_999_999)
    for (const performanceTarget of ['', ' ', '0', '000', '-1', '+1', '1.0', '1.5', '1e3', '0x10', '10%', '1,00',
      '1,,000', ',100', '1234,567', '1 000', '1,000.00', '10000000000', '10,000,000,000']) {
      const draft = { ...initialDraft(plan), performanceTarget }
      expect(validateDraft(draft).performanceTarget).toBe(true)
      expect(() => planCommand(period, draft)).toThrow()
    }
  })

  it('年季月创建和编辑分别提交商机与业绩，不提交占比、只读完成值或周任务', () => {
    const draft = { ...initialDraft(null), amount: '0.1', percentage: '20', performanceTarget: '1,234', completedPerformance: 999 }
    for (const kind of ['year', 'quarter', 'month'] as const) {
      const p = periodFor(kind, period.start)
      expect(validateDraft(draft, kind)).toEqual({ count: false, amount: false, performanceTarget: false, tasks: [] })
      expect(validateDraft({ ...draft, amount: '' }, kind).amount).toBe(true)
      expect(validateDraft({ ...draft, performanceTarget: '' }, kind).performanceTarget).toBe(true)
      const goals = { kind, date: p.start, opportunityAmount: 0.1, performanceTarget: 1234 }
      expect(amountCommand(p, draft)).toEqual(goals)
      expect(planCommand(p, draft, 1)).toEqual({ ...goals, version: 1 })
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
    const blank = { ...plan, version: 0, opportunityCount: 0, opportunityAmount: 0, performanceTarget: 0, completedPerformance: null,
      opportunities: [], projects: [], channels: [], tasks: [] }
    expect(needsInput(blank)).toBe(true)
    expect(entryFromPlan(blank)).toMatchObject({ completedAmount: null, performanceTarget: 0, completedPerformance: null })
    expect(initialDraft(blank)).toMatchObject({ count: '', amount: '', performanceTarget: '' })
    const saved = { ...blank, version: 1, performanceTarget: 1, completedPerformance: 0 }
    expect(needsInput(saved)).toBe(false)
    expect(initialDraft(saved)).toMatchObject({ count: '0', amount: '0', performanceTarget: '1' })
    expect(planCommand(period, initialDraft(saved), blank.version)).toMatchObject({
      version: 0, opportunityCount: 0, opportunityAmount: 0, performanceTarget: 1,
    })
  })

  it('按整元汇总真实商机，保留到分的计划目标，项目推进只统计数量', () => {
    expect(planTotals(plan)).toEqual({
      opportunities: { count: 2, goal: 1, amount: 30, amountGoal: 0.1 },
      projects: { count: 1, goal: 2 },
      channels: { count: 1, goal: 2 }, tasks: { count: 1, goal: 2 },
    })
  })

  it('拒绝空白、越界、精度丢失和空任务，商机目标允许显式为零', () => {
    const empty = initialDraft(null)
    expect(validateDraft(empty)).toMatchObject({ count: true, amount: true, performanceTarget: true })
    for (const amount of ['1.001', '-1', '1e2', '10000000000', ' ']) expect(validateDraft({ ...empty, amount }).amount).toBe(true)
    expect(validateDraft({ ...empty, amount: '0', count: '0', performanceTarget: '1' }))
      .toEqual({ count: false, amount: false, performanceTarget: false, tasks: [] })
    expect(validateDraft({ ...empty, count: '1000000', amount: '9999999999.99', tasks: [{ title: ' ', completed: false }] }))
      .toEqual({ count: true, amount: false, performanceTarget: true, tasks: [true] })
  })

  it('编辑只写目标、选中编号和手动任务，不能回传伪造的自动业绩', () => {
    const draft = { ...initialDraft(plan), completedPerformance: 999 }
    draft.tasks = [...draft.tasks, { title: ' 拜访 ', completed: false }]
    expect(planCommand(period, draft, plan.version)).toEqual({
      kind: 'week', date: period.start, version: 4, opportunityCount: 1, opportunityAmount: 0.1, performanceTarget: 1800,
      projectIds: ['a', 'c'], channelIds: ['d', 'e'], tasks: [...plan.tasks, { title: '拜访', completed: false }],
    })
  })
})
