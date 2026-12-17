import { formatMoney } from '@Shared/utils/currency'
import { ancestorsOf, periodFor, planKinds, shiftDate, withinParent, type Period, type PlanEntry } from './plans'

export const periodKey = ({ kind, start }: Period) => `${kind}:${start}`

export type PlanNode = {
  key: string
  period: Period
  entry?: PlanEntry
  ancestors: PlanNode[]
  children: PlanNode[]
}

/** A legacy week or month may have missing ancestors. Group it without inventing saved plans. */
export function buildPlanTree(entries: readonly PlanEntry[]) {
  const nodes = new Map<string, PlanNode>()
  const roots: PlanNode[] = []
  for (const entry of entries) {
    const path: PlanNode[] = []
    for (const period of [...ancestorsOf(entry), entry]) {
      const key = periodKey(period)
      let node = nodes.get(key)
      if (!node) {
        node = { period, key, ancestors: [...path], children: [] }
        nodes.set(key, node)
        const siblings = path.at(-1)?.children ?? roots
        siblings.push(node)
      }
      if (period === entry) node.entry = entry
      path.push(node)
    }
  }
  roots.sort((a, b) => b.period.start.localeCompare(a.period.start))
  const branches: string[] = []
  for (const { key, children } of nodes.values()) {
    if (!children.length) continue
    branches.push(key)
    children.sort((a, b) => a.period.start.localeCompare(b.period.start))
  }
  return { roots, nodes, branches }
}

export function visiblePlans(roots: PlanNode[], expanded: ReadonlySet<string>): PlanNode[] {
  return roots.flatMap((node) => expanded.has(node.key) ? [node, ...visiblePlans(node.children, expanded)] : [node])
}

export function currentPath(today: string) {
  return planKinds.map((kind) => periodKey(periodFor(kind, today)))
}

/** Prefer this period if available, then the first gap in the selected parent. */
export function availableChild({ period, children }: PlanNode, today: string) {
  const kind = planKinds[planKinds.indexOf(period.kind) + 1]
  if (!kind) return
  const used = new Set(children.filter((child) => child.entry).map((child) => child.period.start))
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
