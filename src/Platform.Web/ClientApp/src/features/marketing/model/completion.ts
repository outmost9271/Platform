import { percent, type BoardPerson, type PlanState } from './board'
import { reviewStatus, type PlanStatus } from './planStatus'
import type { Period } from './plans'
import type { ReviewKind } from './review'

export const categories = ['unmatched', 'adjust', 'stop', 'noFollowUp', 'stageBehind', 'missingProject', 'noBreakthrough', 'partialBreakthrough'] as const
export type Category = typeof categories[number]
export type WorkItem = {
  userId: string; userName: string; type: ReviewKind; index: number; name: string; customerName: string | null
  date: string | null; category: Category | null; completed: boolean; explained: boolean
}
export type Completion = Period & { items: WorkItem[] }
export type WorkFilter = 'all' | 'done' | 'open' | 'explained' | 'needed'
export type WorkSelection = { type?: ReviewKind; status: WorkFilter }

// A plan opportunity counts only when it has a valid review match. The number of new deals is a different metric.
export function workTotals(items: readonly WorkItem[]) {
  const counts = new Map<Category, number>()
  let done = 0
  let explained = 0
  for (const item of items) {
    if (item.completed) done++
    else {
      if (item.explained) explained++
      if (item.category) counts.set(item.category, (counts.get(item.category) ?? 0) + 1)
    }
  }
  const open = items.length - done
  return { all: items.length, done, open, explained, needed: open - explained, counts, rate: percent({ count: done, goal: items.length }, 2) }
}

export function filterWork(items: readonly WorkItem[], { type, status }: WorkSelection, category: string | null, search: string) {
  const term = search.trim().toLowerCase()
  return items.filter((item) => {
    if (type && type !== item.type || category && category !== item.category) return false
    if (status === 'done' && !item.completed || status === 'open' && item.completed) return false
    if (status === 'explained' && !item.explained || status === 'needed' && (item.completed || item.explained)) return false
    return !term || [item.name, item.userName, item.customerName].some((field) => field?.toLowerCase().includes(term))
  }).sort((a, b) => Number(a.completed) - Number(b.completed) || Number(a.explained) - Number(b.explained))
}

export function boardStatus(plan: PlanState, period: Period, today: string) {
  return plan.status === 'filled' ? reviewStatus({ ...period, reviewedAt: plan.reviewedAt }, today) : plan.status
}

export function groupProgress(members: BoardPerson[], period: Period, today: string) {
  const counts: Record<PlanStatus | 'missing', number> = { missing: 0, pending: 0, active: 0, future: 0, due: 0, overdue: 0, reviewed: 0 }
  for (const member of members) counts[boardStatus(member[period.kind], period, today)]++
  const created = members.length - counts.missing
  return { ...counts, created, filled: created - counts.pending }
}

// Do not turn a plan without any work items into a completed plan.
export function completionByOwner(items: WorkItem[], members: BoardPerson[], period: Period) {
  const byOwner = Map.groupBy(items, (item) => item.userId)
  const progress = new Map<string, ReturnType<typeof workTotals>>()
  const plans = { complete: 0, partial: 0, unfinished: 0, empty: 0 }
  for (const member of members) {
    if (!member[period.kind].metrics) continue
    const summary = workTotals(byOwner.get(member.userId) ?? [])
    progress.set(member.userId, summary)
    if (!summary.all) plans.empty++
    else if (!summary.open) plans.complete++
    else if (summary.done) plans.partial++
    else plans.unfinished++
  }
  return { plans, progress }
}
