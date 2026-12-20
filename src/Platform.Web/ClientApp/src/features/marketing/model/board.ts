import dayjs from 'dayjs'
import type { Period, PlanKind } from './plans'

export type Counts = { count: number; goal: number }
type WithAmount = Counts & { amount: number; amountGoal: number }
export type Metrics = { opportunities: WithAmount; projects: Counts; breakthroughs: Counts }
export type PlanState = { status: 'missing' | 'pending'; metrics: null } | { status: 'filled'; metrics: Metrics }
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
export type DetailScope = { scope: 'personal' } | { scope: 'team'; groupId: string; memberId?: string }
export type BoardDetail = {
  userId: string; userName: string; id: string | null; name: string
  code: string | null; customerName: string | null; date: string | null
  completed: boolean; deleted: boolean
} & ({ type: 'opportunities'; amount: number } | { type: Exclude<keyof Metrics, 'opportunities'> })
export type DetailResponse = Period & { dimension: DetailKind; items: BoardDetail[] }

// Opportunity count and amount are outcomes, not follow-up work.
export function execution({ projects, breakthroughs }: Metrics): Counts {
  return {
    count: projects.count + breakthroughs.count,
    goal: projects.goal + breakthroughs.goal,
  }
}

export const amountOf = ({ amount, amountGoal }: WithAmount): Counts => ({ count: amount, goal: amountGoal })

export function percent({ count, goal }: Counts, decimals: 1 | 2 = 1) {
  if (!goal) return null
  const scale = 10 ** decimals
  const rounded = Math.round(count / goal * (100 * scale)) / scale
  // Don't show 100% for a target still short by a small amount.
  return count < goal ? Math.min(100 - 1 / scale, rounded) : rounded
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

// Sum member targets and actuals first, not their percentages. Only plan targets include cents.
export function summarize(items: readonly PlanState[]): Metrics | null {
  const totals: Metrics = {
    opportunities: { count: 0, goal: 0, amount: 0, amountGoal: 0 },
    projects: { count: 0, goal: 0 },
    breakthroughs: { count: 0, goal: 0 },
  }
  let filled = false
  for (const { metrics } of items) {
    if (!metrics) continue
    filled = true
    add(totals.opportunities, metrics.opportunities)
    totals.opportunities.amount += metrics.opportunities.amount
    totals.opportunities.amountGoal += Math.round(metrics.opportunities.amountGoal * 100)
    add(totals.projects, metrics.projects)
    add(totals.breakthroughs, metrics.breakthroughs)
  }
  totals.opportunities.amountGoal /= 100
  return filled ? totals : null
}

function monthlyRank(person: BoardPerson) {
  const goal = person.month.metrics?.opportunities
  // A real 0% ranks above an absent or undefined rate. Don't sort rounded display values.
  return goal?.amountGoal ? goal.amount / goal.amountGoal : -1
}

export function groupSummary({ members, personal }: BoardOverview) {
  const others = members.filter((person) => person.userId !== personal.userId)
  others.sort((a, b) => monthlyRank(b) - monthlyRank(a))
  const total = (kind: PlanKind) => summarize(members.map((person) => person[kind]))
  return {
    others,
    includesSelf: others.length !== members.length,
    totals: { year: total('year'), quarter: total('quarter'), month: total('month'), week: total('week') },
  }
}
