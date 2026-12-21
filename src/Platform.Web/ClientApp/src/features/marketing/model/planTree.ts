import { formatMoney } from '@Shared/utils/currency'
import { matchesPlanFilter, planStatus, type PlanFilter } from './planStatus'
import { ancestorsOf, periodFor, planKinds, shiftDate, withinParent, type Period, type PlanEntry } from './plans'

export const periodKey = ({ kind, start }: Period) => `${kind}:${start}`

export type PlanNode = {
  key: string
  entry: PlanEntry
  ancestors: PlanNode[]
  children: PlanNode[]
}

/** Index all saved periods before linking them; a partial hierarchy is not a usable list. */
export function buildPlanTree(entries: readonly PlanEntry[]) {
  const nodes = new Map<string, PlanNode>()
  const roots: PlanNode[] = []
  for (const entry of entries) {
    const key = periodKey(entry)
    if (nodes.has(key)) return null
    nodes.set(key, { key, entry, ancestors: [], children: [] })
  }
  for (const node of nodes.values()) {
    for (const period of ancestorsOf(node.entry)) {
      const ancestor = nodes.get(periodKey(period))
      if (!ancestor) return null
      node.ancestors.push(ancestor)
    }
    const siblings = node.ancestors.at(-1)?.children ?? roots
    siblings.push(node)
  }
  roots.sort((a, b) => b.entry.start.localeCompare(a.entry.start))
  for (const { children } of nodes.values()) {
    children.sort((a, b) => a.entry.start.localeCompare(b.entry.start))
  }
  return { roots, nodes }
}

export function currentPlan(nodes: ReadonlyMap<string, PlanNode>, today: string) {
  const key = planKinds.map((kind) => periodKey(periodFor(kind, today))).findLast((value) => nodes.has(value))
  return key ? nodes.get(key) : undefined
}

// A week is a row in its Monday's month, which can be in the previous calendar year.
export function calendarScope(node: PlanNode) {
  return node.entry.kind === 'week' ? node.ancestors.at(-1)! : node
}

// Traverse every level before filtering: a matching week need not have a matching parent.
export function planGroups(roots: PlanNode[], filter: PlanFilter, today: string) {
  let level = roots
  return planKinds.map((kind) => {
    const rows = level.filter(({ entry }) => matchesPlanFilter(planStatus(entry, today), filter))
    level = level.flatMap((node) => node.children)
    return { kind, rows }
  }).filter(({ rows }) => rows.length)
}

/** Prefer this period if available, then the first gap in the selected parent. */
export function availableChild({ entry: period, children }: PlanNode, today: string) {
  const kind = planKinds[planKinds.indexOf(period.kind) + 1]
  if (!kind) return
  const used = new Set(children.map((child) => child.entry.start))
  let candidate = periodFor(kind, period.start)
  let first: Period | undefined
  while (candidate.start <= period.end) {
    // The week containing day one may belong to the previous month.
    if (withinParent(candidate, period) && !used.has(candidate.start)) {
      if (candidate.start <= today && today <= candidate.end) return candidate
      first ??= candidate
    }
    candidate = periodFor(kind, shiftDate(kind, candidate.start, 1))
  }
  return first
}

const tenThousands = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })

// Use 万 only when the shortened value preserves the exact amount, including cents.
export function planMoney(amount: number, compact: boolean) {
  return compact && amount >= 10000 && amount % 100 === 0
    ? `${tenThousands.format(amount / 10000)} 万` : formatMoney(amount)
}
