import type { Period, PlanKind } from './plans'

export type Counts = { count: number; goal: number }
type Amounts = { amount: number; amountGoal: number }
export type AmountKind = 'opportunities' | 'performance'
export type Metrics = { opportunities: Counts & Amounts; performance: Amounts; projects: Counts; breakthroughs: Counts }
export type PlanState = { closedAt?: number | null } & (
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

// A weekly opportunity target is a count. Its amountGoal is only an API placeholder.
export function boardMeasure(metrics: Metrics, kind: PlanKind, dimension: AmountKind) {
  const amounts = amountOf(metrics[dimension])
  const goal = kind === 'week' && dimension === 'opportunities' ? null : amounts.goal
  return { actual: amounts.count, goal, rate: goal === null ? null : percent(amounts, 2) }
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
  // Weekly work always follows the selected week, even when the amount columns show a longer period.
  const week = kind === 'week' ? total : summarize(members.map((person) => person.week))
  return { others, sortedBy, total, size: members.length, weeklyTasks: week && execution(week) }
}
