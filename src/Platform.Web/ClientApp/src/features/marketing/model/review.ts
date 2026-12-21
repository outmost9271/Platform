import { needsInput, sumOpportunityAmounts, type Period, type Plan } from './plans'

export type ReviewKind = 'opportunities' | 'projects' | 'breakthroughs'
export type ReviewTab = 'overview' | ReviewKind | 'summary'
export type Decision = {
  kind: ReviewKind; index: number; projectIds: string[]; outcome: string; action: string; reason: string
}
export type ReviewInput = {
  version: number; evidenceKey: string; summary: string; reason: string; improvement: string; note: string; decisions: Decision[]
}
type Deal = Plan['opportunities'][number] & { customerId: string; customerName: string }
type Follow = { followUps: number; mine: number; lastDate: string | null }
type ProjectEvidence = Follow & { stage: number | null; pathChanged: boolean; rolledBack: boolean; result: string | null }
export type Evidence = {
  plan: Plan
  parentAmount: number | null
  deals: Deal[]
  wins: Plan['opportunities']
  projects: ProjectEvidence[]
  contacts: (Follow & { id: string; name: string })[][]
  revisions?: { version: number; changedAt: number; performanceGoal: number; opportunityAmount: number;
    opportunities: string[]; projects: string[]; breakthroughs: string[] }[]
  children: (Period & { filled: boolean; closedAt: number | null; completedAmount: number | null; completedPerformance: number | null })[]
}
export type Review = {
  evidence: Evidence; evidenceKey: string; userId: string; userName: string; closedAt: number | null; input: ReviewInput | null
}
export type ReviewResponse = { requestToken: string; review: Review; live: Evidence | null }

export function candidates({ plan, deals }: Evidence, index: number) {
  return deals.filter((item) => item.customerId === plan.opportunityItems[index].customerId)
}

// Do not guess between two similar names or preselect one project for two planned items.
function suggested(evidence: Evidence, index: number) {
  const { opportunityItems } = evidence.plan
  const target = opportunityItems[index]
  const same = opportunityItems.filter((o) => o.customerId === target.customerId && o.name === target.name)
  const matches = candidates(evidence, index).filter((o) => o.name === target.name)
  return same.length === 1 && matches.length === 1 ? [matches[0].id] : []
}

export function newReview({ evidence, evidenceKey, input }: Review): ReviewInput {
  if (input) return input
  const { plan } = evidence
  const make = (kind: ReviewKind, index: number): Decision => ({
    kind, index, projectIds: kind === 'opportunities' ? suggested(evidence, index) : [], outcome: '', action: '', reason: '',
  })
  return {
    version: plan.version, evidenceKey, summary: '', reason: '', improvement: '', note: '',
    decisions: [
      ...plan.opportunityItems.map((_, i) => make('opportunities', i)),
      ...plan.projects.map((_, i) => make('projects', i)),
      ...plan.breakthroughs.map((_, i) => make('breakthroughs', i)),
    ],
  }
}

export function projectCheck({ plan, projects }: Evidence, i: number) {
  const { stage, pathChanged, mine, followUps, result } = projects[i]
  const { stagePath, targetStage } = plan.projects[i]
  const path = [...stagePath, 6]
  const reached = !pathChanged && stage !== null && path.indexOf(stage) >= path.indexOf(targetStage)
  const joint = !mine && followUps > 0
  return { reached, joint, needsAction: !reached || !mine || result === 'lost' || result === 'invalid' }
}

export function checkDecision(evidence: Evidence, row: Decision) {
  const { index, kind, outcome, action, reason } = row
  const isContact = kind === 'breakthroughs'
  const contacts = isContact ? evidence.contacts[index] : []
  const covered = contacts.filter((c) => c.followUps > 0).length
  const project = kind === 'projects' ? projectCheck(evidence, index) : null
  const joint = project?.joint ?? contacts.some((c) => !c.mine && c.followUps > 0)
  const needsAction = project?.needsAction ?? (isContact ? outcome !== 'achieved' || joint : !row.projectIds.length)
  const effectMissing = isContact && (!outcome || (outcome === 'achieved' && covered !== contacts.length) || (outcome === 'contacted' && !covered))
  const jointOnly = joint && outcome === 'achieved'
  const missing = effectMissing || (needsAction && (!action || (jointOnly && action !== 'joint') || !reason.trim()))
  return { needsAction, joint, jointOnly, covered, missing, effectMissing }
}

export function reviewStatus(evidence: Evidence, draft: ReviewInput) {
  const { plan, deals } = evidence
  const missed = needsInput(plan) || (plan.completedPerformance ?? 0) < plan.performanceGoal ||
    sumOpportunityAmounts(deals) < plan.opportunityAmount || (plan.kind === 'week' && deals.length < plan.opportunityCount)
  const pending: Decision[] = []
  const claimed = new Set<string>()
  let improve = missed
  let matched = 0
  for (const row of draft.decisions) {
    const state = checkDecision(evidence, row)
    const duplicate = row.projectIds.some((id) => claimed.has(id))
    if (row.projectIds.length) matched++
    for (const id of row.projectIds) claimed.add(id)
    if (state.needsAction && !state.jointOnly) improve = true
    if (state.missing || duplicate) pending.push(row)
  }
  const missingField = !draft.summary.trim() ? 'summary' : missed && !draft.reason.trim() ? 'reason'
    : improve && !draft.improvement.trim() ? 'improvement' : null
  return { missed, improve, pending, matched, claimed, missingField }
}

export function changeDecision(evidence: Evidence, draft: ReviewInput, next: Decision): ReviewInput {
  const { needsAction, jointOnly } = checkDecision(evidence, next)
  const clean = !needsAction ? { ...next, action: '', reason: '' } : jointOnly ? { ...next, action: 'joint' } : next
  return { ...draft, decisions: draft.decisions.map((row) => row.kind === next.kind && row.index === next.index ? clean : row) }
}

// Only reuse selections against the exact same evidence. Keep free text on a conflicting read.
export function reconcile(review: Review, draft: ReviewInput): ReviewInput {
  if (review.input) return review.input
  const fresh = newReview(review)
  if (draft.evidenceKey === review.evidenceKey && draft.version === fresh.version && Array.isArray(draft.decisions) &&
    draft.decisions.length === fresh.decisions.length && fresh.decisions.every((item, i) => {
      const saved = draft.decisions[i]
      return item.kind === saved?.kind && item.index === saved.index && Array.isArray(saved.projectIds) &&
        [saved.action, saved.outcome, saved.reason].every((value) => typeof value === 'string')
    })) return draft
  return { ...fresh, summary: draft.summary, reason: draft.reason, improvement: draft.improvement, note: draft.note }
}
