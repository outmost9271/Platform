import { addChannelFollowUp, channelFollowUpsUrl, readChannelFollowUps } from '@Features/channels/public/followUps'
import { addCustomerFollowUp, customerUrl, followUpsUrl, readCustomerFollowUps } from '@Features/customers/public/followUps'
import { addProjectFollowUp, projectsBaseUrl, readProjectFollowUps } from '@Features/projects/public/followUps'
import type { FollowUpContext, FollowUpDraft, FollowUpKind } from '../model/followUps'
import { plansUrl } from './marketingPlansApi'

export { ProjectFollowUpUnavailableError } from '@Features/projects/public/followUps'

/** Invalidate cached files and progress without discarding unrelated drafts or the active board. */
export function affectedByFollowUp(kind: FollowUpKind, id: string, key: unknown) {
  const url = Array.isArray(key) ? key[0] : key
  if (typeof url !== 'string') return false
  if (kind === 'customer') {
    return url === customerUrl(id) || url.startsWith(`${followUpsUrl(id)}?`) || url.startsWith(`${customerUrl(id)}/overview`)
  }
  if (url.startsWith(`${plansUrl}?kind=week&`) || url.startsWith(`${plansUrl}/board/details?`)) return true
  return kind === 'channel' ? url === channelFollowUpsUrl(id) : url.startsWith(`${projectsBaseUrl}?`)
}

function recent<T extends { date: string; createdAt: number | string }>(items: readonly T[]) {
  return [...items].sort((a, b) => b.date.localeCompare(a.date) ||
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 3)
}

export async function readFollowUp(
  kind: FollowUpKind, id: string, userId: string, isAdmin: boolean
): Promise<FollowUpContext> {
  switch (kind) {
    case 'project': {
      const { version, items } = await readProjectFollowUps(id, userId, isAdmin)
      const history = recent(items).map(({ id, date, userName, content, nextPlan }) =>
        ({ id, date, authorName: userName, content, nextPlan }))
      return { version, contacts: [], history }
    }
    case 'customer': {
      const { contacts, items } = await readCustomerFollowUps(id)
      const history = recent(items).map(({ id, date, authorName, content, nextPlan, contactName, method }) =>
        ({ id, date, authorName, content, nextPlan, contactName, method }))
      return { contacts, history }
    }
    case 'channel': {
      const items = await readChannelFollowUps(id)
      const history = recent(items).map(({ id, date, userName, content }) => ({ id, date, authorName: userName, content }))
      return { contacts: [], history }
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
    case 'customer': return addCustomerFollowUp(id, draft, context.contacts, requestToken)
    case 'channel': return addChannelFollowUp(id, date, content, requestToken)
  }
}
