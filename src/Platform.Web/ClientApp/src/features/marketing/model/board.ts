import dayjs from 'dayjs'
import { monthlyShare, type Period, type PlanKind } from './plans'

export type Counts = { count: number; goal: number }
type Amounts = { amount: number; amountGoal: number }
export type AmountKind = 'opportunities' | 'performance'
export type Metrics = { opportunities: Counts & Amounts; performance: Amounts; projects: Counts; breakthroughs: Counts }
export type PlanState = { closedAt?: string | null } & (
  { status: 'missing' | 'pending'; metrics: null } | { status: 'filled'; metrics: Metrics }
)
export type BoardPerson = { userId: string; name: string } & Record<PlanKind, PlanState>
export type BoardPeriods = Record<PlanKind, Period>
export const targetPeriods = { weekMonth: ['week', 'month'], quarterYear: ['quarter', 'year'] } as const
export type TargetRange = keyof typeof targetPeriods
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
export type DetailScope = { scope: 'personal' } | { scope: 'team'; groupId: string; memberId?: string }
export type BoardDetail = {
  userId: string; userName: string; id: string | null; name: string
  code: string | null; customerName: string | null; date: string | null
  completed: boolean
} & ({ type: AmountKind; amount: number } | { type: Exclude<keyof Metrics, AmountKind> })
export type DetailResponse = Period & { dimension: DetailKind; items: BoardDetail[] }

// Opportunity counts, amounts and won sales are outcomes, not follow-up work.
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
  const rounded = Math.round(count / goal * (100 * scale)) / scale
  // Don't show 100% for a target still short by a small amount.
  return count < goal ? Math.min(100 - 1 / scale, rounded) : rounded
}

export const rateText = (rate: number | null) => rate === null ? '—' : `${rate}%`

// Weekly amountGoal is a placeholder. Only the count has a weekly opportunity target.
export function weeklyOpportunityRates(opportunities: Metrics['opportunities'], monthGoal: number | null) {
  return { share: monthlyShare(opportunities.amount, monthGoal), countRate: percent(opportunities, 2) }
}

/** Calendar days through today, inclusive. The selected week is not the reference clock. */
export function elapsedPercent({ start, end }: Period, today: string) {
  if (today < start) return 0
  if (today >= end) return 100
  const first = dayjs(start)
  const elapsed = dayjs(today).diff(first, 'day') + 1
  return Math.round(elapsed * 10000 / (dayjs(end).diff(first, 'day') + 1)) / 100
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
    projects: { count: 0, goal: 0 },
    breakthroughs: { count: 0, goal: 0 },
  }
  let filled = 0
  for (const { metrics } of items) {
    if (!metrics) continue
    filled++
    add(totals.opportunities, metrics.opportunities)
    for (const kind of ['opportunities', 'performance'] as const) {
      totals[kind].amount += Math.round(metrics[kind].amount * 100)
      totals[kind].amountGoal += Math.round(metrics[kind].amountGoal * 100)
    }
    add(totals.projects, metrics.projects)
    add(totals.breakthroughs, metrics.breakthroughs)
  }
  for (const amounts of [totals.opportunities, totals.performance]) {
    amounts.amount /= 100
    amounts.amountGoal /= 100
  }
  return filled ? { ...totals, filled } : null
}

// Match the weekly actuals and drill-down exactly. Never use a partial denominator.
function weeklyMonthGoal(members: readonly BoardPerson[]) {
  let cents = 0
  for (const { week, month } of members) {
    if (!week.metrics) continue
    if (!month.metrics) return null
    cents += Math.round(month.metrics.opportunities.amountGoal * 100)
  }
  return cents / 100
}

export function groupSummary({ members, personal }: BoardOverview, kind: PlanKind = 'month') {
  const sortedBy: AmountKind = kind === 'week' ? 'performance' : 'opportunities'
  function rank(person: BoardPerson) {
    const goal = person[kind].metrics?.[sortedBy]
    // A real 0% ranks above an absent or undefined rate. Don't sort rounded display values.
    return goal?.amountGoal ? goal.amount / goal.amountGoal : -1
  }
  const others = members.filter((person) => person.userId !== personal.userId)
  others.sort((a, b) => rank(b) - rank(a))
  const total = summarize(members.map((person) => person[kind]))
  return {
    others, sortedBy, total, size: members.length,
    includesSelf: others.length !== members.length,
    monthGoal: kind === 'week' && total ? weeklyMonthGoal(members) : null,
  }
}
