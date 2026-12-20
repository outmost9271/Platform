import dayjs from 'dayjs'
import { needsInput, type Period, type Plan, type PlanEntry } from './plans'

export type PlanStatus = 'pending' | 'future' | 'active' | 'due' | 'overdue' | 'closed'
export const planFilters = ['all', 'due', 'overdue', 'closed'] as const
export type PlanFilter = typeof planFilters[number]

const graceDays = { week: 2, month: 5, quarter: 7, year: 15 }

// Both endpoints are Beijing calendar dates. The last grace day is still on time.
export function deadline({ kind, end }: Period): string {
  return dayjs(end).add(graceDays[kind], 'day').format('YYYY-MM-DD')
}

export function planStatus(plan: PlanEntry | Plan, today: string): PlanStatus {
  if (plan.closedAt) return 'closed'
  if (today > plan.end) return today > deadline(plan) ? 'overdue' : 'due'
  if (needsInput(plan)) return 'pending'
  return today < plan.start ? 'future' : 'active'
}

export function matchesPlanFilter(status: PlanStatus, filter: PlanFilter) {
  return filter === 'all' || status === filter || (filter === 'due' && status === 'overdue')
}

export function planCounts(items: readonly PlanEntry[], today: string) {
  const counts = { all: items.length, due: 0, overdue: 0, closed: 0 }
  for (const item of items) {
    const status = planStatus(item, today)
    if (matchesPlanFilter(status, 'due')) counts.due++
    if (status === 'overdue' || status === 'closed') counts[status]++
  }
  return counts
}
