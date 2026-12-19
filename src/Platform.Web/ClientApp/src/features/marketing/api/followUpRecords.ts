import { addChannelFollowUp, channelFollowUpsUrl, readChannelFollowUps } from '@Features/channels/public/followUps'
import { addCustomerFollowUp, customerUrl, followUpsUrl, readCustomerFollowUps } from '@Features/customers/public/followUps'
import { addProjectFollowUp, projectsBaseUrl, readProjectFollowUps, type ProjectFollowUpDraft } from '@Features/projects/public/followUps'
import type { FollowUpContext, FollowUpDraft, FollowUpKind } from '../model/followUps'
import { plansUrl } from './marketingPlansApi'

export { ProjectFollowUpUnavailableError, ProjectFollowUpVersionError } from '@Features/projects/public/followUps'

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

function recent<T extends { date: string; createdAt: number }>(items: readonly T[]) {
  return [...items].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 3)
}

export async function readFollowUp(
  kind: FollowUpKind, id: string, userId: string, isAdmin: boolean, canUseChannels: boolean
): Promise<FollowUpContext> {
  switch (kind) {
    case 'project': {
      const { options, items } = await readProjectFollowUps(id, userId, isAdmin, canUseChannels)
      const history = recent(items).map(({ id, date, userName, content, nextPlan, contacts, channels }) =>
        ({ id, date, authorName: userName, content, nextPlan, project: { contacts, channels } }))
      return { project: options, history }
    }
    case 'customer': {
      const { contacts, channels, items } = await readCustomerFollowUps(id)
      return { contacts, channels, history: recent(items) }
    }
    case 'channel': {
      const items = await readChannelFollowUps(id)
      const history = recent(items).map(({ id, date, userName, content }) => ({ id, date, authorName: userName, content }))
      return { contacts: [], history }
    }
  }
}

export async function saveFollowUp(
  kind: FollowUpKind, id: string, draft: FollowUpDraft | ProjectFollowUpDraft, context: FollowUpContext, requestToken: string
): Promise<void> {
  const { date, content } = draft
  if (!requestToken.trim() || !date || !content.trim()) throw new Error('Missing follow-up data or request token')
  switch (kind) {
    case 'project':
      if (!context.project || !('channels' in draft)) throw new Error('Missing project follow-up data')
      await addProjectFollowUp(id, draft, context.project, requestToken)
      return
    case 'customer':
      if (!('followUpType' in draft)) throw new Error('Missing customer follow-up data')
      return addCustomerFollowUp(id, draft, context, requestToken)
    case 'channel': return addChannelFollowUp(id, date, content, requestToken)
  }
}
