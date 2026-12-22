import dayjs from 'dayjs'
import { needsInput, type Period, type Plan, type PlanEntry } from './plans'

export type PlanStatus = 'pending' | 'future' | 'active' | 'due' | 'overdue' | 'reviewed'
export const planFilters = ['all', 'pending', 'due', 'overdue', 'reviewed'] as const
export type PlanFilter = typeof planFilters[number]

const graceDays = { week: 2, month: 5, quarter: 7, year: 15 }

// Both endpoints are Beijing calendar dates. The last grace day is still on time.
export function deadline({ kind, end }: Period): string {
  return dayjs(end).add(graceDays[kind], 'day').format('YYYY-MM-DD')
}

export function planStatus(plan: PlanEntry | Plan, today: string): PlanStatus {
  return needsInput(plan) ? 'pending' : reviewStatus(plan, today)
}

export function reviewStatus(plan: Period & { reviewedAt?: number | null }, today: string): Exclude<PlanStatus, 'pending'> {
  if (plan.reviewedAt != null) return 'reviewed'
  if (today > plan.end) return today > deadline(plan) ? 'overdue' : 'due'
  return today < plan.start ? 'future' : 'active'
}

export function matchesPlanFilter(status: PlanStatus, filter: PlanFilter) {
  return filter === 'all' || status === filter || (filter === 'due' && status === 'overdue')
}

export function planCounts(items: readonly PlanEntry[], today: string) {
  const counts = { all: items.length, pending: 0, due: 0, overdue: 0, reviewed: 0 }
  for (const item of items) {
    const status = planStatus(item, today)
    if (matchesPlanFilter(status, 'due')) counts.due++
    if (status === 'overdue' || status === 'reviewed' || status === 'pending') counts[status]++
  }
  return counts
}
