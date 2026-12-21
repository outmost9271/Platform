import type { Plan } from './plans'

export type ReviewKind = 'opportunities' | 'projects' | 'breakthroughs'
export type Decision = {
  kind: ReviewKind; index: number; projectId: string | null; action: string; reason: string
}
export type ReviewInput = { version: number; evidenceKey: string; decisions: Decision[] }
type Deal = Plan['opportunities'][number] & { customerId: string; customerName: string }
export type Evidence = { plan: Plan; deals: Deal[] }
export type Review = { evidence: Evidence; evidenceKey: string; input: ReviewInput | null }
export type ReviewResponse = { requestToken: string; review: Review }
export const reasonLimit = 1000

// The server scopes deals to the plan owner. Never infer a match from the project name.
export function candidates({ plan, deals }: Evidence, index: number) {
  const { customerId } = plan.opportunityItems[index]
  return deals.filter((deal) => deal.customerId === customerId && deal.date >= plan.start && deal.date <= plan.end)
}

export function checkDecision(plan: Plan, row: Decision) {
  const { kind, index, projectId, action, reason } = row
  const completed = kind === 'opportunities' ? projectId !== null
    : kind === 'projects' ? plan.projects[index].completed : !!plan.breakthroughs[index].followUpDate
  const missingAction = !completed && kind === 'opportunities' && action !== 'adjust' && action !== 'stop'
  const invalidReason = !completed && (!reason.trim() || reason.length > reasonLimit)
  return { completed, missingAction, invalidReason, missing: missingAction || invalidReason }
}

function cleanDecision(evidence: Evidence, row: Decision, claimed: Set<string>): Decision {
  const { kind, index, projectId, action, reason } = row
  const opportunity = kind === 'opportunities'
  const match = opportunity && projectId && !claimed.has(projectId) && candidates(evidence, index).some((deal) => deal.id === projectId)
  const next = { kind, index, projectId: match ? projectId : null, action: '', reason: '' }
  if (!checkDecision(evidence.plan, next).completed) {
    if (opportunity && (action === 'adjust' || action === 'stop')) next.action = action
    next.reason = reason
  }
  return next
}

// Indexes are local to a plan version. Rebuild the rows using today's evidence, even after a successful save.
export function newReview({ evidence, evidenceKey, input }: Review): ReviewInput {
  const { plan } = evidence
  const saved = input?.version === plan.version ? input.decisions : []
  const claimed = new Set<string>()
  function make(kind: ReviewKind, index: number) {
    const row = saved.find((item) => item.kind === kind && item.index === index)
    const next = cleanDecision(evidence, row ?? { kind, index, projectId: null, action: '', reason: '' }, claimed)
    if (next.projectId) claimed.add(next.projectId)
    return next
  }
  return {
    version: plan.version, evidenceKey,
    decisions: [
      ...(plan.kind === 'week' ? plan.opportunityItems.map((_, i) => make('opportunities', i)) : []),
      ...plan.projects.map((_, i) => make('projects', i)),
      ...plan.breakthroughs.map((_, i) => make('breakthroughs', i)),
    ],
  }
}

export function changeDecision(evidence: Evidence, draft: ReviewInput, next: Decision): ReviewInput {
  const same = (row: Decision) => row.kind === next.kind && row.index === next.index
  const claimed = new Set(draft.decisions.flatMap((row) => !same(row) && row.projectId ? [row.projectId] : []))
  const clean = cleanDecision(evidence, next, claimed)
  if (next.projectId && !clean.projectId) return draft
  return { ...draft, decisions: draft.decisions.map((row) => same(row) ? clean : row) }
}

const equal = (a: Decision, b: Decision) => a.kind === b.kind && a.index === b.index &&
  a.projectId === b.projectId && a.action === b.action && a.reason === b.reason

export function hasChanges(base: ReviewInput, draft: ReviewInput) {
  return base.decisions.length !== draft.decisions.length || base.decisions.some((row, i) => !equal(row, draft.decisions[i]))
}

// Keep independent edits, but never silently overwrite a concurrent edit or move text to another plan item.
export function reconcile(latest: Review, base: ReviewInput, draft: ReviewInput): ReviewInput | null {
  const fresh = newReview(latest)
  if (!hasChanges(base, draft)) return fresh
  if (fresh.version !== base.version || fresh.decisions.length !== base.decisions.length) return null
  for (const [i, row] of draft.decisions.entries()) {
    if (equal(row, base.decisions[i]) || equal(row, fresh.decisions[i])) continue
    if (!equal(base.decisions[i], fresh.decisions[i])) return null
    fresh.decisions[i] = row
  }
  // Changed completion or eligibility may invalidate a local reason or project choice.
  return hasChanges(fresh, newReview({ ...latest, input: fresh })) ? null : fresh
}
