import dayjs from 'dayjs'
import { getCalendarWeek } from '@Shared/utils/calendarWeek'

export const planKinds = ['year', 'quarter', 'month', 'week'] as const
export type PlanKind = typeof planKinds[number]
export const isPlanKind = (value: string | null): value is PlanKind => planKinds.some((kind) => kind === value)
export type Period = { kind: PlanKind; start: string; end: string }
export type NamedRecord = { id: string; name: string }
type CustomerWork = { customerId: string; customerName: string; description: string }
export type OpportunityItem = CustomerWork & { name: string }
export type ProjectChoice = NamedRecord & { code?: string; currentStage: number; stagePath: number[] }
export type ProjectItem = ProjectChoice & { targetStage: number; description: string }
export type BreakthroughItem = CustomerWork & { contacts: NamedRecord[] }
export type WorkItem = OpportunityItem | ProjectItem | BreakthroughItem
export type WeeklyWork = { opportunityItems: OpportunityItem[]; projects: ProjectItem[]; breakthroughs: BreakthroughItem[] }
export const workLimit = 100
type PlanBase = Period & {
  id: string
  version: number
  opportunityCount: number
  opportunityAmount: number
}
export type PlanEntry = PlanBase & { completedAmount: number | null }
export type PlanListResponse = { requestToken: string; items: PlanEntry[] }
export type Plan = PlanBase & {
  opportunities: { id: string; name: string; amount: number; date: string }[]
  opportunityItems: OpportunityItem[]
  projects: (ProjectItem & { followUpDate: string | null })[]
  breakthroughs: (BreakthroughItem & { followUpDate: string | null })[]
}
export type PlanResponse = { requestToken: string; plan: Plan | null; parentAmount: number | null }
export type AmountDraft = { amount: string; percentage?: string }
export type Draft = AmountDraft & WeeklyWork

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

// Plan targets allow zero and cents, independently of the whole-yuan amount on a project.
export function validPlanAmount(raw: string) {
  return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw.trim()) && Number(raw) <= 9_999_999_999.99
}

// Percentages are an input aid, not a second stored target. Round once, in integer cents.
const cents = (amount: number) => BigInt(Math.round(amount * 100))
const rounded = (numerator: bigint, denominator: bigint) => (numerator + denominator / 2n) / denominator
const hundredPercent = 1_000_000n // four decimal places in percentage points

export function percentageOf(amount: string, parentAmount: number | null) {
  if (!parentAmount || !validPlanAmount(amount)) return ''
  return shareOfGoal(Number(amount), parentAmount)
}

// Actuals can exceed the maximum value allowed for an individual plan target.
export function shareOfGoal(amount: number, parentAmount: number | null) {
  if (!parentAmount) return ''
  const value = rounded(cents(amount) * hundredPercent, cents(parentAmount))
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
    amount: filled ? String(plan.opportunityAmount) : '',
    opportunityItems: plan?.opportunityItems ?? [], projects: plan?.projects ?? [], breakthroughs: plan?.breakthroughs ?? [],
  }
}

export function targetStages({ currentStage, stagePath }: ProjectChoice) {
  const index = stagePath.indexOf(currentStage)
  return index < 0 ? [] : [...stagePath.slice(index + 1), 6]
}

export function workErrors(item: WorkItem, projects: ProjectItem[], index: number) {
  const project = 'id' in item
  return {
    customer: !project && !item.customerId,
    name: !project && 'name' in item && !item.name.trim(),
    contacts: 'contacts' in item && !item.contacts.length,
    project: project && !item.id,
    duplicate: project && projects.some((other, i) => i !== index && other.id === item.id),
    stage: project && !targetStages(item).includes(item.targetStage),
    description: !item.description.trim(),
  }
}

export function changeWork(draft: Draft, item: WorkItem, index: number, remove = false): Draft {
  function update<T>(items: T[], next: T) {
    const result = [...items]
    if (remove) result.splice(index, 1)
    else result[index] = next
    return result
  }
  if ('id' in item) return { ...draft, projects: update(draft.projects, item) }
  if ('contacts' in item) return { ...draft, breakthroughs: update(draft.breakthroughs, item) }
  return { ...draft, opportunityItems: update(draft.opportunityItems, item) }
}

export function amountCommand(period: Period, amount: string, version?: number) {
  return { kind: period.kind, date: period.start, version, opportunityAmount: Number(amount) }
}

// Never send calculated metrics, labels or follow-up dates back as editable plan data.
export function planCommand(period: Period, draft: Draft, version?: number) {
  if (period.kind !== 'week') return amountCommand(period, draft.amount, version)
  return {
    kind: period.kind, date: period.start, version, performanceGoal: Number(draft.amount),
    opportunityItems: draft.opportunityItems.map(({ customerId, name, description }) =>
      ({ customerId, name: name.trim(), description: description.trim() })),
    projects: draft.projects.map(({ id, currentStage, targetStage, description }) =>
      ({ id, currentStage, targetStage, description: description.trim() })),
    breakthroughs: draft.breakthroughs.map(({ customerId, contacts, description }) =>
      ({ customerId, contactIds: contacts.map(({ id }) => id), description: description.trim() })),
  }
}

export const sumOpportunityAmounts = (items: readonly { amount: number }[]) =>
  items.reduce((total, item) => total + item.amount, 0)

export function entryFromPlan(plan: Plan): PlanEntry {
  const { id, kind, start, end, version, opportunityCount, opportunityAmount } = plan
  return { id, kind, start, end, version, opportunityCount, opportunityAmount,
    completedAmount: needsInput(plan) ? null : sumOpportunityAmounts(plan.opportunities) }
}

export function planTotals(plan: Plan) {
  return {
    opportunities: { count: plan.opportunities.length, goal: plan.opportunityCount,
      amount: sumOpportunityAmounts(plan.opportunities), amountGoal: plan.opportunityAmount },
    projects: { count: plan.projects.filter((project) => project.followUpDate).length, goal: plan.projects.length },
    breakthroughs: { count: plan.breakthroughs.filter((item) => item.followUpDate).length, goal: plan.breakthroughs.length },
  }
}
