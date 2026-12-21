import { describe, expect, it } from 'vitest'
import { toBusinessDate } from '@Shared/utils/businessDate'
import { summarize, type PlanState } from './board'
import { entryFromPlan, needsInput, periodFor, type Plan, type PlanEntry, type PlanKind } from './plans'
import { deadline, planCounts, planStatus, type PlanFilter } from './planStatus'
import { availableChild, buildPlanTree, periodKey, planGroups } from './planTree'

function entry(kind: PlanKind, date: string, version = 1): PlanEntry {
  return {
    ...periodFor(kind, date), id: `${kind}:${date}`, version, opportunityCount: 0, opportunityAmount: 0,
    performanceGoal: 0, completedAmount: version ? 0 : null, completedPerformance: version ? 0 : null,
  }
}

const closedAt = Date.parse('2027-01-11T03:00:00Z')

describe('计划完结状态', () => {
  for (const [kind, date, first, last, late] of [
    ['week', '2026-12-28', '2027-01-04', '2027-01-05', '2027-01-06'],
    ['month', '2028-02-01', '2028-03-01', '2028-03-05', '2028-03-06'],
    ['quarter', '2026-10-01', '2027-01-01', '2027-01-07', '2027-01-08'],
    ['year', '2026-01-01', '2027-01-01', '2027-01-15', '2027-01-16'],
  ] as const) {
    it(`${kind} 结束次日开始待完结，截止日结束后才逾期`, () => {
      const plan = entry(kind, date)
      expect(deadline(plan)).toBe(last)
      expect(planStatus(plan, plan.start)).toBe('active')
      expect(planStatus(plan, plan.end)).toBe('active')
      expect(planStatus(plan, first)).toBe('due')
      expect(planStatus(plan, last)).toBe('due')
      expect(planStatus(plan, late)).toBe('overdue')
    })
  }

  it('按北京时间跨日，未填报优先于未来，结束后仍需完结', () => {
    const week = entry('week', '2026-12-28', 0)
    expect(planStatus({ ...week, version: 1 }, '2026-12-27')).toBe('future')
    expect(planStatus(week, '2026-12-27')).toBe('pending')
    expect(planStatus(week, toBusinessDate('2027-01-03T15:59:59Z'))).toBe('pending')
    expect(planStatus(week, toBusinessDate('2027-01-03T16:00:00Z'))).toBe('due')
    expect(planStatus({ ...week, closedAt: null }, '2027-01-06')).toBe('overdue')
  })

  it('版本零完结优先，不将未填报转成已填零目标或看板填报人数', () => {
    const plan: Plan = {
      ...entry('week', '2027-01-04', 0), closedAt, opportunities: [], opportunityItems: [], projects: [], breakthroughs: [],
    }
    const summary = entryFromPlan(plan)
    expect(summary).toMatchObject({ version: 0, closedAt, completedAmount: null, completedPerformance: null })
    expect(needsInput(summary)).toBe(true)
    expect(planStatus(plan, '2027-01-11')).toBe('closed')
    expect(planStatus(summary, '2027-01-26')).toBe('closed')
    const closed: PlanState = { status: 'pending', metrics: null, closedAt }
    const filled: PlanState = { status: 'filled', closedAt, metrics: {
      opportunities: { count: 2, goal: 0, amount: 30, amountGoal: 0 }, performance: { amount: 42, amountGoal: 20 },
      projects: { count: 0, goal: 0 }, breakthroughs: { count: 0, goal: 0 },
    } }
    expect(summarize([closed, { status: 'missing', metrics: null }])).toBeNull()
    expect(summarize([closed, filled])).toMatchObject({ filled: 1, performance: { amount: 42, amountGoal: 20 } })
  })

  it('待完结含逾期，跨年度筛选按周期分组，不改变上级链或可建周期', () => {
    const today = '2027-01-26'
    const month = entry('month', today)
    const items = [entry('year', today), entry('quarter', today), month,
      { ...entry('week', '2027-01-04', 0), closedAt }, entry('week', '2027-01-11', 0),
      entry('week', '2027-01-18'), entry('week', '2027-01-25')]
    items.push(entry('year', '2026-01-01'))
    const tree = buildPlanTree(items)!
    const groups = (filter: PlanFilter) => planGroups(tree.roots, filter, today)
    expect(planCounts(items, today)).toEqual({ all: 8, due: 3, overdue: 2, closed: 1 })
    expect(groups('due').map(({ kind }) => kind)).toEqual(['year', 'week'])
    expect(groups('due')[1].rows.map(({ entry }) => planStatus(entry, today))).toEqual(['overdue', 'due'])
    expect(groups('overdue').flatMap(({ rows }) => rows.map((node) => node.entry.start))).toEqual(['2026-01-01', '2027-01-11'])
    expect(groups('closed')[0].rows.map((node) => node.entry.start)).toEqual(['2027-01-04'])
    expect(groups('due')[1].rows[0].ancestors.at(-1)?.entry).toBe(month)
    expect(availableChild(tree.nodes.get(periodKey(month))!, today)).toBeUndefined()
  })
})
