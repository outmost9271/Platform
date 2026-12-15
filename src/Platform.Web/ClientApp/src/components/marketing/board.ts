import { plansUrl, type Period } from './plans'

export const boardUrl = `${plansUrl}/board`
export type BoardPerson = { id: string; name: string; groupName: string | null }
export type BoardScope = { groups: { id: string; name: string }[]; people: BoardPerson[] }
export type BoardView = 'personal' | 'team' | 'custom'
export type Counts = { count: number; goal: number }
type WithAmount = Counts & { amount: number; amountGoal: number }
export type Metrics = { opportunities: WithAmount; projects: WithAmount; channels: Counts | null; tasks: Counts }
export type Member = { userId: string; name: string } & (
  | { status: 'missing' | 'pending'; metrics: null }
  | { status: 'filled'; metrics: Metrics }
)
export type BoardResponse = Period & { canUseChannels: boolean; items: Member[] }
export type DetailKind = keyof Metrics | 'execution'
export type DetailScope = { scope: 'personal' } | { scope: 'team'; groupId: string; memberId?: string }
export type BoardDetail = {
  type: keyof Metrics; userId: string; userName: string; id: string | null; name: string
  code: string | null; customerName: string | null; amount: number | null; date: string | null
  completed: boolean; deleted: boolean
}
export type DetailResponse = Period & { dimension: DetailKind; items: BoardDetail[] }

export function detailQuery(period: Period, target: DetailScope, dimension: DetailKind) {
  const params = new URLSearchParams({ kind: period.kind, date: period.start, scope: target.scope, dimension })
  if (target.scope === 'team') {
    params.set('groupId', target.groupId)
    if (target.memberId) params.set('memberId', target.memberId)
  }
  return `${boardUrl}/details?${params}`
}

export function boardQuery(period: Period, view: BoardView, scope: BoardScope | undefined, groupId: string, ids: string[]) {
  const params = new URLSearchParams({ kind: period.kind, date: period.start, scope: view })
  if (view === 'team') {
    if (!scope?.groups.some((group) => group.id === groupId)) return null
    params.set('groupId', groupId)
  } else if (view === 'custom') {
    const available = new Set(scope?.people.map((person) => person.id))
    if (!ids.length || !ids.every((id) => available.has(id))) return null
    params.set('ids', [...new Set(ids)].sort().join(','))
  }
  return `${boardUrl}?${params}`
}

// Compare like units only. A new opportunity or a large amount cannot complete a follow-up task.
export function execution({ projects, channels, tasks }: Metrics): Counts {
  return {
    count: projects.count + (channels?.count ?? 0) + tasks.count,
    goal: projects.goal + (channels?.goal ?? 0) + tasks.goal,
  }
}

export const amountOf = ({ amount, amountGoal }: WithAmount): Counts => ({ count: amount, goal: amountGoal })

export function percent({ count, goal }: Counts) {
  if (!goal) return null
  const rounded = Math.round(count / goal * 1000) / 10
  // Don't show 100% for a target still short by a small amount.
  return count < goal ? Math.min(99.9, rounded) : rounded
}

function add(target: Counts, source: Counts) {
  target.count += source.count
  target.goal += source.goal
}

// Sum member targets and actuals first, not their percentages. Amounts are accumulated in cents.
export function summarize(items: Member[], canUseChannels: boolean) {
  const totals: Metrics = {
    opportunities: { count: 0, goal: 0, amount: 0, amountGoal: 0 },
    projects: { count: 0, goal: 0, amount: 0, amountGoal: 0 },
    channels: canUseChannels ? { count: 0, goal: 0 } : null,
    tasks: { count: 0, goal: 0 },
  }
  const statuses = { missing: 0, pending: 0, filled: 0 }
  for (const member of items) {
    statuses[member.status]++
    const { metrics } = member
    if (!metrics) continue
    for (const key of ['opportunities', 'projects'] as const) {
      add(totals[key], metrics[key])
      totals[key].amount += Math.round(metrics[key].amount * 100)
      totals[key].amountGoal += Math.round(metrics[key].amountGoal * 100)
    }
    if (totals.channels && metrics.channels) add(totals.channels, metrics.channels)
    add(totals.tasks, metrics.tasks)
  }
  for (const key of ['opportunities', 'projects'] as const) {
    totals[key].amount /= 100
    totals[key].amountGoal /= 100
  }
  return { statuses, totals: statuses.filled ? totals : null }
}
