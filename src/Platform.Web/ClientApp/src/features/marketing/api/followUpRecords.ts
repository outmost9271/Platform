import { addCustomerFollowUp, affectedCustomerFollowUp, readCustomerFollowUpOptions } from '@Features/customers/public/followUps'
import { addProjectFollowUp, projectsBaseUrl, readCustomerProjectFollowUpOptions, type ProjectFollowUpDraft } from '@Features/projects/public/followUps'
import type { FollowUpContext, FollowUpDraft, FollowUpKind } from '../model/followUps'
import { affectedPlanProgress } from '../public/planLinks'

export { ProjectFollowUpUnavailableError, ProjectFollowUpVersionError } from '@Features/projects/public/followUps'

/** Invalidate cached files and progress without discarding unrelated drafts or the active board. */
export function affectedByFollowUp(kind: FollowUpKind, id: string, key: unknown) {
  const url = Array.isArray(key) ? key[0] : key
  if (typeof url !== 'string') return false
  if (affectedPlanProgress(key)) return true
  if (kind === 'customer') return affectedCustomerFollowUp(id, url)
  return url.startsWith(`${projectsBaseUrl}?`)
}

export async function readFollowUp(
  customerId: string, projectId: string | undefined, userId: string, isAdmin: boolean, canUseChannels: boolean
): Promise<FollowUpContext> {
  if (projectId) {
    return { project: await readCustomerProjectFollowUpOptions(projectId, customerId, userId, isAdmin, canUseChannels) }
  }
  const options = await readCustomerFollowUpOptions(customerId)
  return { customer: canUseChannels ? options : { ...options, channels: null } }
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
      if (!context.customer || !('followUpType' in draft)) throw new Error('Missing customer follow-up data')
      return addCustomerFollowUp(id, draft, context.customer, requestToken)
  }
}
