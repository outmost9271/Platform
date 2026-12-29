import { periodFor, shiftDate, type Period, type PlanKind } from './plans'

export type Counts = { count: number; goal: number }
type Amounts = { amount: number; amountGoal: number }
export const amountColumns = ['performance', 'grossProfit', 'opportunities'] as const
export type AmountKind = typeof amountColumns[number]
export type Metrics = Record<AmountKind, Amounts> & { opportunities: Counts; projects: Counts; breakthroughs: Counts }
export type PlanState = { reviewedAt?: number | null } & (
  { status: 'missing' | 'pending'; metrics: null } | { status: 'filled'; metrics: Metrics }
)
export type BoardPerson = { userId: string; name: string } & Record<PlanKind, PlanState>
export type BoardPeriods = Record<PlanKind, Period>
export type BoardGroup = { id: string; name: string }
export type BoardOverview = {
  groups: BoardGroup[]
  groupId: string | null
  canUseChannels: boolean
  periods: BoardPeriods
  personal: BoardPerson
  members: BoardPerson[]
}
export type DetailKind = keyof Metrics | 'execution'
export const isAmountKind = (kind: DetailKind): kind is AmountKind => amountColumns.some((column) => column === kind)
export type DetailScope = { scope: 'personal' } | { scope: 'team'; groupId: string; memberId?: string }
export type BoardDetail = {
  userId: string; userName: string; id: string | null; name: string
  code: string | null; customerName: string | null; date: string | null
  completed: boolean
} & (
  | { type: 'opportunities'; amount?: number | null }
  | { type: 'performance' | 'grossProfit'; amount: number }
  | { type: Exclude<keyof Metrics, AmountKind>; amount?: never }
)
export type DetailResponse = Period & { dimension: DetailKind; items: BoardDetail[] }

// Financial results and opportunity counts are outcomes, not follow-up work.
export function execution({ projects, breakthroughs }: Metrics): Counts {
  return {
    count: projects.count + breakthroughs.count,
    goal: projects.goal + breakthroughs.goal,
  }
}

export const amountOf = ({ amount, amountGoal }: Amounts): Counts => ({ count: amount, goal: amountGoal })

export function percent({ count, goal }: Counts, decimals: 1 | 2 = 1) {
  if (!goal) return null
  const scale = 10 ** decimals
  // Round half away from zero for losses too. Both inputs have at most two decimal places.
  const units = Math.round(Math.abs(count) * 100)
  const rounded = Math.sign(count) * Math.round(units * (100 * scale) / Math.round(goal * 100)) / scale
  // Don't show 100% for a target still short by a small amount.
  return count < goal ? Math.min(100 - 1 / scale, rounded) : rounded
}

export const rateText = (rate: number | null) => rate === null ? '—' : `${rate}%`
export const boardRateText = (rate: number | null) => rate === null ? '—' : `${rate.toFixed(2)}%`

export function boardMeasure(metrics: Metrics, dimension: AmountKind) {
  const amounts = amountOf(metrics[dimension])
  return { actual: amounts.count, goal: amounts.goal, rate: percent(amounts, 2) }
}

function add(target: Counts, source: Counts) {
  target.count += source.count
  target.goal += source.goal
}

// Sum member targets and actuals in cents before calculating rates, including tax-inclusive quotes.
export function summarize(items: readonly PlanState[]) {
  const totals: Metrics = {
    opportunities: { count: 0, goal: 0, amount: 0, amountGoal: 0 },
    performance: { amount: 0, amountGoal: 0 },
    grossProfit: { amount: 0, amountGoal: 0 },
    projects: { count: 0, goal: 0 },
    breakthroughs: { count: 0, goal: 0 },
  }
  let filled = 0
  for (const { metrics } of items) {
    if (!metrics) continue
    filled++
    add(totals.opportunities, metrics.opportunities)
    for (const kind of amountColumns) {
      totals[kind].amount += Math.round(metrics[kind].amount * 100)
      totals[kind].amountGoal += Math.round(metrics[kind].amountGoal * 100)
    }
    add(totals.projects, metrics.projects)
    add(totals.breakthroughs, metrics.breakthroughs)
  }
  for (const kind of amountColumns) {
    totals[kind].amount /= 100
    totals[kind].amountGoal /= 100
  }
  return filled ? { ...totals, filled } : null
}

// The overview API derives all larger periods from Monday. A calendar may return a first day in the previous week's tail.
export function boardWeek(kind: PlanKind, date: string) {
  const week = periodFor('week', date)
  return kind !== 'week' && week.start < periodFor(kind, date).start
    ? periodFor('week', shiftDate('week', week.start, 1)) : week
}

export function groupSummary({ members, personal }: BoardOverview, kind: PlanKind = 'week') {
  const sortedBy: AmountKind = kind === 'week' ? 'performance' : 'opportunities'
  function rank(person: BoardPerson) {
    const goal = person[kind].metrics?.[sortedBy]
    // A real 0% ranks above an absent or undefined rate. Don't sort rounded display values.
    return goal?.amountGoal ? goal.amount / goal.amountGoal : -1
  }
  const others = members.filter((person) => person.userId !== personal.userId)
  others.sort((a, b) => rank(b) - rank(a))
  const total = summarize(members.map((person) => person[kind]))
  return { others, sortedBy, total, size: members.length }
}
