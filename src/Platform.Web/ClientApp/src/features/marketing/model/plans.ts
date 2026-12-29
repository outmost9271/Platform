import dayjs from 'dayjs'
import type { ProjectSummary } from '@Features/projects/public/contracts'
import { getCalendarWeek } from '@Shared/utils/calendarWeek'
import { wanNumber, wanToYuan } from '@Shared/utils/currency'

export const planKinds = ['year', 'quarter', 'month', 'week'] as const
export type PlanKind = typeof planKinds[number]
export const isPlanKind = (value: string | null): value is PlanKind => planKinds.some((kind) => kind === value)
export type Period = { kind: PlanKind; start: string; end: string }
export type NamedRecord = { id: string; name: string }
type CustomerWork = { customerId: string; customerName: string; description: string }
export type OpportunityItem = CustomerWork & { name: string; amount: number }
export type ProjectChoice = NamedRecord & { code?: string; currentStage: number; stagePath: ProjectSummary['stagePath'] }
export type ProjectItem = ProjectChoice & { targetStage: number; description: string }
type ProjectDraft = ProjectItem & { restart?: true }
export type BreakthroughItem = CustomerWork & { contacts: NamedRecord[] }
export type WorkItem = OpportunityItem | ProjectDraft | BreakthroughItem
export type PlanWork = { opportunityItems: OpportunityItem[]; projects: ProjectDraft[]; breakthroughs: BreakthroughItem[] }
export const workLimit = 100
type PlanBase = Period & {
  id: string
  version: number
  reviewedAt?: number | null
  opportunityCount: number
  opportunityAmount: number
  performanceGoal: number
  completedPerformance: number | null
  grossProfitGoal: number
  completedGrossProfit: number | null
}
export type PlanEntry = PlanBase & { completedAmount: number | null }
export type PlanListResponse = { requestToken: string; items: PlanEntry[] }
export type Plan = PlanBase & {
  lateEntry?: boolean
  opportunities: { id: string; name: string; amount: number | null; date: string }[]
  opportunityItems: OpportunityItem[]
  projects: (ProjectItem & { followUpDate: string | null; actualStage: number | null; completed: boolean })[]
  breakthroughs: (BreakthroughItem & { followUpDate: string | null })[]
}
export type PlanResponse = { requestToken: string; plan: Plan | null; parentAmount: number | null }
// Sales and opportunity inputs use 万元. Gross profit and all plan/API numbers stay in yuan.
export type Draft = PlanWork & { opportunityAmount: string; performanceGoal: string; grossProfitGoal: string }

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

export function withinParent(period: Period, parent: Period) {
  return planKinds[planKinds.indexOf(parent.kind) + 1] === period.kind &&
    period.start >= parent.start && period.start <= parent.end
}

export function planHierarchy(period: Period, items: PlanEntry[]) {
  const find = (p: Period) => items.find((item) => item.kind === p.kind && item.start === p.start)
  const ancestors = ancestorsOf(period)
  const missing = ancestors.find((p) => !find(p))
  const parent = ancestors.length ? find(ancestors[ancestors.length - 1]) : undefined
  return { existing: find(period), missing, parent }
}

export const maxPlanAmount = 9_999_999_999.99

// Six decimal places in 万元 preserve cents. Reject exponents and excess precision before conversion.
export function validPlanAmount(raw: string) {
  const value = raw.trim()
  return /^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/.test(value) && Number(value) <= maxPlanAmount / 10_000
}

// Whole yuan only. Validate the original text so 1.0 and 1e2 cannot become valid integers.
export const validGrossProfitGoal = (raw: string) => /^[1-9]\d{0,9}$/.test(raw)

// Sum and replace rows in integer cents so an exact total at the limit is still valid.
const cents = (amount: number) => Math.round(amount * 100)
const sumOpportunityCents = (items: readonly { amount: number | null }[]) =>
  items.reduce((total, { amount }) => amount == null ? total : total + cents(amount), 0)
export const sumOpportunityAmounts = (items: readonly { amount: number | null }[]) => sumOpportunityCents(items) / 100

export function opportunityAmountError(raw: string, items: OpportunityItem[], index: number) {
  if (!raw.trim()) return 'required'
  if (!validPlanAmount(raw)) return 'invalid'
  const others = sumOpportunityCents(items) - cents(items[index]?.amount ?? 0)
  if (others + cents(wanToYuan(raw)) > cents(maxPlanAmount)) return 'total'
}

export function validWeeklyGoal(items: OpportunityItem[]) {
  return items.every(({ amount }) => amount >= 0 && amount <= maxPlanAmount && cents(amount) / 100 === amount)
    && sumOpportunityCents(items) <= cents(maxPlanAmount)
}

// Ratios are display-only. Round once, in integer cents.
const rounded = (numerator: bigint, denominator: bigint) => (numerator + denominator / 2n) / denominator
const hundredPercent = 1_000_000n // four decimal places in percentage points

export function percentageOf(draftWan: string, parentAmount: number | null) {
  if (!parentAmount || !validPlanAmount(draftWan)) return ''
  return shareOfGoal(wanToYuan(draftWan.trim()), parentAmount)
}

// Actuals can exceed the maximum value allowed for an individual plan target.
export function shareOfGoal(amount: number, parentAmount: number | null) {
  if (!parentAmount) return ''
  const value = rounded(BigInt(cents(amount)) * hundredPercent, BigInt(cents(parentAmount)))
  const fraction = String(value % 10000n).padStart(4, '0').replace(/0+$/, '')
  return `${value / 10000n}${fraction ? `.${fraction}` : ''}`
}

export function monthlyShare(actual: number, parentAmount: number | null) {
  const share = shareOfGoal(actual, parentAmount)
  if (!share) return { rate: null, text: '—' }
  return { rate: Number(share), text: actual > 0 && share === '0' ? '<0.0001%' : `${share}%` }
}

export function validGoals(kind: PlanKind, draft: Draft) {
  return validPlanAmount(draft.performanceGoal) && validGrossProfitGoal(draft.grossProfitGoal) && (kind === 'week'
    ? validWeeklyGoal(draft.opportunityItems) : validPlanAmount(draft.opportunityAmount))
}

export const opportunityTarget = (plan: PlanBase) => plan.opportunityAmount

// Every period starts at version zero. Only sales and opportunity goals can stay zero after saving.
export const needsInput = (entry: PlanBase) => entry.version === 0

export function initialDraft(plan: Plan | null): Draft {
  if (!plan || needsInput(plan)) {
    return { performanceGoal: '', grossProfitGoal: '', opportunityAmount: '', opportunityItems: [], projects: [], breakthroughs: [] }
  }
  return {
    performanceGoal: wanNumber(plan.performanceGoal),
    grossProfitGoal: String(plan.grossProfitGoal),
    opportunityAmount: plan.kind === 'week' ? '' : wanNumber(plan.opportunityAmount),
    opportunityItems: plan.opportunityItems,
    projects: plan.projects.map(({ id, name, code, currentStage, stagePath, targetStage, description }) =>
      ({ id, name, code, currentStage, stagePath, targetStage, description })),
    breakthroughs: plan.breakthroughs.map(({ customerId, customerName, contacts, description }) =>
      ({ customerId, customerName, contacts, description })),
  }
}

// The editable closing stage is already in each path. Only the final outcome is a target-only step.
const closedStage = 7
export function targetStages({ currentStage, stagePath }: ProjectChoice) {
  const index = stagePath.indexOf(currentStage)
  return index < 0 || currentStage === closedStage ? [] : [...stagePath.slice(index), closedStage]
}

// Only a removal confirmed in the outer draft releases the saved stage snapshot.
export function chooseProject(choice: ProjectChoice, item: ProjectDraft, projects: ProjectDraft[], savedProjects: ProjectItem[]): ProjectDraft {
  const saved = savedProjects.find(({ id }) => id === choice.id)
  const retained = projects.find(({ id }) => id === choice.id)
  const restart = saved && (!retained || retained.restart)
  const { id, name, code, currentStage, stagePath } = saved && !restart ? saved : choice
  const keepGoal = id === item.id && currentStage === item.currentStage && targetStages({ id, name, currentStage, stagePath }).includes(item.targetStage)
  return { id, name, code, currentStage, stagePath, targetStage: keepGoal ? item.targetStage : 0,
    description: item.description, ...(restart ? { restart: true } : {}) }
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

// Never send calculated metrics, labels or follow-up dates back as editable plan data.
export function planCommand(period: Period, draft: Draft, version: number) {
  const opportunity = period.kind === 'week'
    ? { opportunityItems: draft.opportunityItems.map(({ customerId, name, amount, description }) =>
        ({ customerId, name: name.trim(), amount, description: description.trim() })) }
    : { opportunityAmount: wanToYuan(draft.opportunityAmount.trim()) }
  return {
    kind: period.kind, date: period.start, version,
    performanceGoal: wanToYuan(draft.performanceGoal.trim()), grossProfitGoal: Number(draft.grossProfitGoal), ...opportunity,
    projects: draft.projects.map(({ id, currentStage, targetStage, description, restart }) =>
      ({ id, currentStage, targetStage, description: description.trim(), ...(restart ? { restart: true } : {}) })),
    breakthroughs: draft.breakthroughs.map(({ customerId, contacts, description }) =>
      ({ customerId, contactIds: contacts.map(({ id }) => id), description: description.trim() })),
  }
}

export function entryFromPlan(plan: Plan): PlanEntry {
  const { id, kind, start, end, version, reviewedAt, opportunityCount, opportunityAmount, performanceGoal } = plan
  const pending = needsInput(plan)
  return { id, kind, start, end, version, reviewedAt, opportunityCount, opportunityAmount, performanceGoal,
    grossProfitGoal: pending ? 0 : plan.grossProfitGoal,
    completedAmount: pending ? null : sumOpportunityAmounts(plan.opportunities),
    completedPerformance: pending ? null : plan.completedPerformance,
    completedGrossProfit: pending ? null : plan.completedGrossProfit }
}

export function planTotals(plan: Plan) {
  return {
    opportunities: { count: plan.opportunities.length, goal: plan.opportunityCount,
      amount: sumOpportunityAmounts(plan.opportunities), amountGoal: opportunityTarget(plan) },
    projects: { count: plan.projects.filter((project) => project.completed).length, goal: plan.projects.length },
    breakthroughs: { count: plan.breakthroughs.filter((item) => item.followUpDate != null).length, goal: plan.breakthroughs.length },
  }
}
