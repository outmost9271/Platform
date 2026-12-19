import { followUpDraft, type FollowUpDetails, type FollowUpOptions } from '@Features/customers/public/followUps'
import type { ProjectFollowUpOptions, ProjectFollowUpPeople } from '@Features/projects/public/followUps'
import type { Period } from './plans'

export { followUpDraft, followUpErrors, hasFollowUpChoices } from '@Features/customers/public/followUps'
export type FollowUpKind = 'project' | 'customer'
export type FollowUpDraft = ReturnType<typeof followUpDraft>
export type FollowUpTarget = {
  id: string
  name: string
  code: string | null
  customerName: string | null
  completed: boolean
  lastDate: string | null
}
export type FollowUpTargets = {
  requestToken: string
  planned: FollowUpTarget[]
  items: FollowUpTarget[]
  total: number
  page: number
}
export type FollowUpContext = {
  customer?: FollowUpOptions
  project?: ProjectFollowUpOptions
  history: ((FollowUpDetails | { followUpType?: never }) & {
    project?: ProjectFollowUpPeople
    id: string
    date: string
    authorName: string
    content: string
    nextPlan: string | null
  })[]
}

export const followUpPageSize = 30
export function targetsUrl(type: FollowUpKind, week: Period, search = '', page = 1) {
  const params = new URLSearchParams({ type, date: week.start, page: String(page) })
  if (search.trim()) params.set('search', search.trim())
  return `/api/marketing-plans/follow-up-targets?${params}`
}

export function outsideWeek(date: string | null, week: Period) {
  return !!date && (date < week.start || date > week.end)
}

export function hasFollowUpChanges(draft: FollowUpDraft, initialDate: string) {
  return Boolean(draft.date !== initialDate || draft.content || draft.nextPlan || draft.followUpType ||
    draft.contactIds.length || draft.channelIds.length || Object.keys(draft.channelContacts).length)
}

/** Only advance to an unfinished project in the weekly plan. Customers are always picked manually. */
export function nextFollowUp(kind: FollowUpKind, planned: FollowUpTarget[], savedIds: ReadonlySet<string>) {
  if (kind !== 'project') return
  return planned.find(({ id, completed }) => !completed && !savedIds.has(id))
}
