import { describe, expect, it } from 'vitest'
import { toBusinessDate } from '@Shared/utils/businessDate'
import { entryFromPlan, needsInput, periodFor, type Plan, type PlanEntry, type PlanKind } from './plans'
import { deadline, planCounts, planStatus, type PlanFilter } from './planStatus'
import { availableChild, buildPlanTree, periodKey, planGroups } from './planTree'

function entry(kind: PlanKind, date: string, version = 1): PlanEntry {
  return {
    ...periodFor(kind, date), id: `${kind}:${date}`, version, opportunityCount: 0, opportunityAmount: 0,
    performanceGoal: 0, completedAmount: version ? 0 : null, completedPerformance: version ? 0 : null,
    grossProfitGoal: version ? 1 : 0, completedGrossProfit: version ? 0 : null,
  }
}

const reviewedAt = Date.parse('2027-01-11T03:00:00Z')

describe('制定与复盘状态', () => {
  for (const [kind, date, first, last, late] of [
    ['week', '2026-12-28', '2027-01-04', '2027-01-05', '2027-01-06'],
    ['month', '2028-02-01', '2028-03-01', '2028-03-05', '2028-03-06'],
    ['quarter', '2026-10-01', '2027-01-01', '2027-01-07', '2027-01-08'],
    ['year', '2026-01-01', '2027-01-01', '2027-01-15', '2027-01-16'],
  ] as const) {
    it(`${kind} 空计划始终待制定，首次保存后才按周期提醒复盘`, () => {
      const empty: Plan = { ...entry(kind, date, 0), opportunities: [], opportunityItems: [], projects: [], breakthroughs: [] }
      expect(needsInput(empty)).toBe(true)
      expect(entryFromPlan(empty)).toMatchObject({ completedAmount: null, completedPerformance: null, completedGrossProfit: null })
      expect(planStatus(empty, late)).toBe('pending')
      const plan = entry(kind, date)
      expect(deadline(plan)).toBe(last)
      expect(planStatus(plan, plan.start)).toBe('active')
      expect(planStatus(plan, plan.end)).toBe('active')
      expect(planStatus(plan, first)).toBe('due')
      expect(planStatus(plan, last)).toBe('due')
      expect(planStatus(plan, late)).toBe('overdue')
      expect(planStatus({ ...plan, reviewedAt }, late)).toBe('reviewed')
    })
  }

  it('按北京时间跨日，当期也可保存复盘', () => {
    const week = entry('week', '2026-12-28')
    expect(planStatus(week, '2026-12-27')).toBe('future')
    expect(planStatus(week, toBusinessDate('2027-01-03T15:59:59Z'))).toBe('active')
    expect(planStatus(week, toBusinessDate('2027-01-03T16:00:00Z'))).toBe('due')
    expect(planStatus({ ...week, reviewedAt }, week.start)).toBe('reviewed')
  })

  it('待复盘含逾期，不混入待制定；跨年度筛选不改变上级链或可建周期', () => {
    const today = '2027-01-26'
    const month = entry('month', today)
    const items = [entry('year', today), entry('quarter', today), month,
      { ...entry('week', '2027-01-04'), reviewedAt }, entry('week', '2027-01-11', 0),
      entry('week', '2027-01-18'), entry('week', '2027-01-25'), entry('year', '2026-01-01')]
    const tree = buildPlanTree(items)!
    const groups = (filter: PlanFilter) => planGroups(tree.roots, filter, today)
    expect(planCounts(items, today)).toEqual({ all: 8, pending: 1, due: 2, overdue: 1, reviewed: 1 })
    expect(groups('due').map(({ kind }) => kind)).toEqual(['year', 'week'])
    expect(groups('due')[1].rows.map(({ entry }) => planStatus(entry, today))).toEqual(['due'])
    expect(groups('overdue').flatMap(({ rows }) => rows.map((node) => node.entry.start))).toEqual(['2026-01-01'])
    expect(groups('pending')[0].rows[0].entry.start).toBe('2027-01-11')
    expect(groups('reviewed')[0].rows[0].entry.start).toBe('2027-01-04')
    expect(groups('due')[1].rows[0].ancestors.at(-1)?.entry).toBe(month)
    expect(availableChild(tree.nodes.get(periodKey(month))!, today)).toBeUndefined()
  })
})
