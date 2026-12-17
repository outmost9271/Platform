import type { Period } from './plans'

export type BoardPerson = { id: string; name: string; groupName: string | null }
export type BoardScope = { groups: { id: string; name: string }[]; people: BoardPerson[] }
export type BoardView = 'personal' | 'team' | 'custom'
export type Counts = { count: number; goal: number }
type WithAmount = Counts & { amount: number; amountGoal: number }
export type Metrics = { opportunities: WithAmount; projects: Counts; channels: Counts | null; tasks: Counts }
export type Member = { userId: string; name: string } & (
  | { status: 'missing' | 'pending'; metrics: null }
  | { status: 'filled'; metrics: Metrics }
)
export type BoardResponse = Period & { canUseChannels: boolean; items: Member[] }
export type DetailKind = keyof Metrics | 'execution'
export type DetailScope = { scope: 'personal' } | { scope: 'team'; groupId: string; memberId?: string }
export type BoardDetail = {
  userId: string; userName: string; id: string | null; name: string
  code: string | null; customerName: string | null; date: string | null
  completed: boolean; deleted: boolean
} & ({ type: 'opportunities'; amount: number } | { type: Exclude<keyof Metrics, 'opportunities'> })
export type DetailResponse = Period & { dimension: DetailKind; items: BoardDetail[] }

// Compare like units only. A new opportunity or a large amount cannot complete a follow-up task.
export function execution({ projects, channels, tasks }: Metrics): Counts {
  return {
    count: projects.count + (channels?.count ?? 0) + tasks.count,
    goal: projects.goal + (channels?.goal ?? 0) + tasks.goal,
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

function add(target: Counts, source: Counts) {
  target.count += source.count
  target.goal += source.goal
}

// Sum member targets and actuals first, not their percentages. Amounts are accumulated in cents.
export function summarize(items: Member[], canUseChannels: boolean) {
  const totals: Metrics = {
    opportunities: { count: 0, goal: 0, amount: 0, amountGoal: 0 },
    projects: { count: 0, goal: 0 },
    channels: canUseChannels ? { count: 0, goal: 0 } : null,
    tasks: { count: 0, goal: 0 },
  }
  const statuses = { missing: 0, pending: 0, filled: 0 }
  for (const member of items) {
    statuses[member.status]++
    const { metrics } = member
    if (!metrics) continue
    add(totals.opportunities, metrics.opportunities)
    totals.opportunities.amount += Math.round(metrics.opportunities.amount * 100)
    totals.opportunities.amountGoal += Math.round(metrics.opportunities.amountGoal * 100)
    add(totals.projects, metrics.projects)
    if (totals.channels && metrics.channels) add(totals.channels, metrics.channels)
    add(totals.tasks, metrics.tasks)
  }
  totals.opportunities.amount /= 100
  totals.opportunities.amountGoal /= 100
  return { statuses, totals: statuses.filled ? totals : null }
}
