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
  const branches: string[] = []
  for (const { key, children } of nodes.values()) {
    if (!children.length) continue
    branches.push(key)
    children.sort((a, b) => a.entry.start.localeCompare(b.entry.start))
  }
  return { roots, nodes, branches }
}

export function visiblePlans(roots: PlanNode[], expanded?: ReadonlySet<string>): PlanNode[] {
  return roots.flatMap((node) => !expanded || expanded.has(node.key) ? [node, ...visiblePlans(node.children, expanded)] : [node])
}

// Search the entire tree without changing disclosure state or pruning children used by creation.
export function planRows(roots: PlanNode[], expanded: ReadonlySet<string>, filter: PlanFilter, today: string) {
  return visiblePlans(roots, filter === 'all' ? expanded : undefined)
    .map((node) => ({ node, status: planStatus(node.entry, today) }))
    .filter(({ status }) => matchesPlanFilter(status, filter))
}

export function currentPath(today: string) {
  return planKinds.map((kind) => periodKey(periodFor(kind, today)))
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
