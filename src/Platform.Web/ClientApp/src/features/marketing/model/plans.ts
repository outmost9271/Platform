import dayjs from 'dayjs'
import { getCalendarWeek } from '@Shared/utils/calendarWeek'

export const planKinds = ['year', 'quarter', 'month', 'week'] as const
export type PlanKind = typeof planKinds[number]
export const isPlanKind = (value: string | null): value is PlanKind => planKinds.some((kind) => kind === value)
export type TargetType = 'project' | 'channel'
export type Period = { kind: PlanKind; start: string; end: string }
export type Target = { id: string; name: string; deleted?: boolean }
export type Option = Target & { code: string }
export type Task = { title: string; completed: boolean }
type PlanBase = Period & {
  id: string
  version: number
  opportunityCount: number
  opportunityAmount: number
  performanceTarget: number
  completedPerformance: number | null
}
export type PlanEntry = PlanBase & { completedAmount: number | null }
export type PlanListResponse = { requestToken: string; items: PlanEntry[] }
export type Plan = PlanBase & {
  opportunities: { id: string; name: string; amount: number; date: string }[]
  projects: (Target & { followUpDate: string | null })[]
  channels: (Target & { deleted: boolean; followUpDate: string | null })[]
  tasks: Task[]
}
export type PlanResponse = { requestToken: string; plan: Plan | null; parentAmount: number | null }
export type AmountDraft = { amount: string; percentage?: string; performanceTarget: string }
export type Draft = AmountDraft & {
  count: string
  projects: Target[]
  channels: Target[]
  tasks: Task[]
}

const iso = 'YYYY-MM-DD'

export function periodFor(kind: PlanKind, date: string): Period {
  if (kind === 'week') return { kind, ...getCalendarWeek(date) }
  const day = dayjs(date)
  const months = kind === 'year' ? 12 : kind === 'quarter' ? 3 : 1
  const start = day.startOf('month').subtract(day.month() % months, 'month')
  return { kind, start: start.format(iso), end: start.add(months, 'month').subtract(1, 'day').format(iso) }
}

export function shiftDate(kind: PlanKind, date: string, by: number) {
  return (kind === 'quarter' ? dayjs(date).add(3 * by, 'month') : dayjs(date).add(by, kind)).format(iso)
}

// A week belongs to the month of its Monday, even if the selected day is in another year.
export function ancestorsOf(period: Period) {
  return planKinds.slice(0, planKinds.indexOf(period.kind)).map((kind) => periodFor(kind, period.start))
}

export function withinParent(period: Period, parent?: Period) {
  return !parent || (planKinds[planKinds.indexOf(parent.kind) + 1] === period.kind &&
    period.start >= parent.start && period.start <= parent.end)
}

export function planHierarchy(period: Period, items: PlanEntry[]) {
  const find = (p: Period) => items.find((item) => item.kind === p.kind && item.start === p.start)
  const ancestors = ancestorsOf(period)
  const missing = ancestors.find((p) => !find(p))
  const parent = ancestors.length ? find(ancestors[ancestors.length - 1]) : undefined
  return { existing: find(period), missing, parentAmount: parent?.opportunityAmount ?? null }
}

// Only the opportunity target allows zero, cents and conversion from a parent share.
export function validPlanAmount(raw: string) {
  return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw.trim()) && Number(raw) <= 9_999_999_999.99
}

export function parsePerformanceTarget(raw: string) {
  const input = raw.trim()
  // Check grouping before removing commas so a typo like 1,00 never changes the goal silently.
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(input)) return null
  const amount = Number(input.replaceAll(',', ''))
  return amount > 0 && amount <= 9_999_999_999 ? amount : null
}

// Percentages are an input aid, not a second stored target. Round once, in integer cents.
const cents = (amount: number) => BigInt(Math.round(amount * 100))
const rounded = (numerator: bigint, denominator: bigint) => (numerator + denominator / 2n) / denominator
const hundredPercent = 1_000_000n // four decimal places in percentage points

export function percentageOf(amount: string, parentAmount: number | null) {
  if (!parentAmount || !validPlanAmount(amount)) return ''
  const value = rounded(cents(Number(amount)) * hundredPercent, cents(parentAmount))
  const fraction = String(value % 10000n).padStart(4, '0').replace(/0+$/, '')
  return `${value / 10000n}${fraction ? `.${fraction}` : ''}`
}

export function amountFromPercentage(raw: string, parentAmount: number | null) {
  const input = raw.trim()
  if (!parentAmount || !/^(?:\d{1,14}(?:\.\d{0,4})?|\.\d{1,4})$/.test(input)) return ''
  const [whole, fraction = ''] = input.split('.')
  const units = BigInt(whole + fraction.padEnd(4, '0'))
  const result = rounded(cents(parentAmount) * units, hundredPercent)
  return `${result / 100n}.${String(result % 100n).padStart(2, '0')}`
}

// Version zero reserves the period only. An explicitly saved zero goal is different.
export const needsInput = (entry: PlanBase) => entry.kind === 'week' && entry.version === 0

export function initialDraft(plan: Plan | null): Draft {
  const filled = plan && !needsInput(plan)
  return {
    count: filled ? String(plan.opportunityCount) : '',
    amount: filled ? String(plan.opportunityAmount) : '',
    performanceTarget: filled ? String(plan.performanceTarget) : '',
    projects: plan?.projects ?? [], channels: plan?.channels ?? [], tasks: plan?.tasks ?? [],
  }
}

export function validateDraft(draft: Draft, kind: PlanKind = 'week') {
  return {
    count: kind === 'week' && (!/^\d+$/.test(draft.count) || Number(draft.count) > 999999),
    amount: !validPlanAmount(draft.amount),
    performanceTarget: parsePerformanceTarget(draft.performanceTarget) === null,
    tasks: kind === 'week' ? draft.tasks.map(({ title }) => !title.trim() || title.trim().length > 200) : [],
  }
}

export function amountCommand(period: Period, draft: AmountDraft, version?: number) {
  const performanceTarget = parsePerformanceTarget(draft.performanceTarget)
  if (performanceTarget === null) throw new Error('Invalid performance target')
  return { kind: period.kind, date: period.start, version, opportunityAmount: Number(draft.amount), performanceTarget }
}

// The server derives progress from project follow-ups and customer opportunity sources.
export function planCommand(period: Period, draft: Draft, version?: number) {
  const goal = amountCommand(period, draft, version)
  if (period.kind !== 'week') return goal
  return {
    ...goal, opportunityCount: Number(draft.count),
    projectIds: draft.projects.map(({ id }) => id), channelIds: draft.channels.map(({ id }) => id),
    tasks: draft.tasks.map(({ title, completed }) => ({ title: title.trim(), completed })),
  }
}

export const sumOpportunityAmounts = (items: readonly { amount: number }[]) =>
  items.reduce((total, item) => total + item.amount, 0)

export function entryFromPlan(plan: Plan): PlanEntry {
  const { id, kind, start, end, version, opportunityCount, opportunityAmount, performanceTarget, completedPerformance } = plan
  return { id, kind, start, end, version, opportunityCount, opportunityAmount, performanceTarget, completedPerformance,
    completedAmount: needsInput(plan) ? null : sumOpportunityAmounts(plan.opportunities) }
}

export function planTotals(plan: Plan) {
  return {
    opportunities: { count: plan.opportunities.length, goal: plan.opportunityCount,
      amount: sumOpportunityAmounts(plan.opportunities), amountGoal: plan.opportunityAmount },
    projects: { count: plan.projects.filter((project) => project.followUpDate).length, goal: plan.projects.length },
    channels: { count: plan.channels.filter((channel) => channel.followUpDate).length, goal: plan.channels.length },
    tasks: { count: plan.tasks.filter((task) => task.completed).length, goal: plan.tasks.length },
  }
}
