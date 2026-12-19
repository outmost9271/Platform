import { addCustomerFollowUp, affectedCustomerFollowUp, readCustomerFollowUps } from '@Features/customers/public/followUps'
import { addProjectFollowUp, projectsBaseUrl, readProjectFollowUps } from '@Features/projects/public/followUps'
import type { FollowUpContext, FollowUpDraft, FollowUpKind } from '../model/followUps'
import { affectedPlanProgress } from '../public/planLinks'

export { ProjectFollowUpUnavailableError } from '@Features/projects/public/followUps'

/** Invalidate cached files and progress without discarding unrelated drafts or the active board. */
export function affectedByFollowUp(kind: FollowUpKind, id: string, key: unknown) {
  const url = Array.isArray(key) ? key[0] : key
  if (typeof url !== 'string') return false
  if (affectedPlanProgress(key)) return true
  if (kind === 'customer') return affectedCustomerFollowUp(id, url)
  return url.startsWith(`${projectsBaseUrl}?`)
}

function recent<T extends { date: string; createdAt: number }>(items: readonly T[]) {
  return [...items].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 3)
}

export async function readFollowUp(
  kind: FollowUpKind, id: string, userId: string, isAdmin: boolean
): Promise<FollowUpContext> {
  switch (kind) {
    case 'project': {
      const { version, items } = await readProjectFollowUps(id, userId, isAdmin)
      const history = recent(items).map(({ id, date, userName, content, nextPlan }) =>
        ({ id, date, authorName: userName, content, nextPlan }))
      return { version, history }
    }
    case 'customer': {
      const { options, items } = await readCustomerFollowUps(id)
      return { customer: options, history: recent(items) }
    }
  }
}

export async function saveFollowUp(
  kind: FollowUpKind, id: string, draft: FollowUpDraft, context: FollowUpContext, requestToken: string
): Promise<void> {
  const { date, content, nextPlan } = draft
  if (!requestToken.trim() || !date || !content.trim()) throw new Error('Missing follow-up data or request token')
  switch (kind) {
    case 'project': return addProjectFollowUp(id, context.version, { date, content, nextPlan }, requestToken)
    case 'customer': {
      if (!context.customer) throw new Error('Missing customer follow-up options')
      return addCustomerFollowUp(id, draft, context.customer, requestToken)
    }
  }
}
