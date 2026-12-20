import { shiftDate, type Period, type PlanWork, type ProjectItem, type WorkItem } from './plans'

type Entry = Period & { id: string; closedAt?: string | null }
export type CarryEntries = { items: Entry[] }
export type CarryReview = {
  review: {
    closedAt: string | null
    evidence: { plan: PlanWork & Entry }
    input: { decisions: { kind: 'opportunities' | 'projects' | 'breakthroughs'; index: number; action: string }[] } | null
  }
}

export function previousEntry(entries: CarryEntries | undefined, period: Period, plan: Entry | null) {
  if (!entries || plan?.closedAt) return
  const sameKind = entries.items.filter(({ kind }) => kind === period.kind)
  const current = sameKind.find(({ start }) => start === period.start)
  if (current?.closedAt || (current && current.id !== plan?.id)) return
  const previous = shiftDate(period.kind, period.start, -1)
  return sameKind.find(({ start, closedAt }) => start === previous && closedAt)
}

// Descriptions, display names and the order of selected contacts can change between periods.
export function workKey(item: WorkItem) {
  if ('id' in item) return item.id
  return JSON.stringify([item.customerId, 'contacts' in item ? item.contacts.map(({ id }) => id).sort() : item.name.trim()])
}

export function carryCandidates(entry: Entry | undefined, response: CarryReview | undefined, draft: PlanWork,
  savedProjects: ProjectItem[], sources: Map<WorkItem, string>): PlanWork {
  const review = response?.review
  const plan = review?.evidence.plan
  if (!entry || !review?.closedAt || !review.input || !plan || plan.id !== entry.id || plan.kind !== entry.kind || plan.start !== entry.start) {
    return { opportunityItems: [], projects: [], breakthroughs: [] }
  }

  // A project removed but not yet saved would still inherit this plan's old stage snapshot on the server.
  const used = new Set([...draft.opportunityItems, ...draft.projects, ...draft.breakthroughs, ...savedProjects].map(workKey))
  for (const key of sources.values()) used.add(key)
  const decisions = new Set(review.input.decisions.filter(({ action }) => action === 'carry').map(({ kind, index }) => `${kind}/${index}`))
  // Match against the evidence arrays before filtering. In particular, opportunities are not actual sales projects.
  const available = (kind: string) => (item: WorkItem, index: number) => decisions.has(`${kind}/${index}`) && !used.has(workKey(item))
  return {
    opportunityItems: plan.kind === 'week' ? plan.opportunityItems.filter(available('opportunities')) : [],
    projects: plan.projects.filter(available('projects')),
    breakthroughs: plan.breakthroughs.filter(available('breakthroughs')),
  }
}
