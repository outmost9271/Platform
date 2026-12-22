import { followUpDraft, followUpSelection, type FollowUpOptions } from '@Features/customers/public/followUps'
import { projectsBaseUrl, projectsPageSize } from '@Features/projects/public/customerRecords'
import type { ProjectFollowUpOptions } from '@Features/projects/public/followUps'
import type { Period } from './plans'

export { followUpDraft, followUpErrors, hasFollowUpChoices } from '@Features/customers/public/followUps'
export type FollowUpKind = 'project' | 'customer'
export type FollowUpDraft = ReturnType<typeof followUpDraft>
export type BoardFollowUpType = NonNullable<FollowUpDraft['followUpType']> | 'project' | ''
export type FollowUpTarget = { id: string; name: string; code?: string | null }
export type CustomerSelection = FollowUpTarget & { token: string }
export type TargetScope = { period: Period } | { customerId: string; admin: boolean }
export type TargetOptions<T extends FollowUpTarget> = {
  items: T[]
  page?: number
  total: number
  planned?: T[]
  requestToken?: string
}
export type TargetPage = TargetOptions<FollowUpTarget> & { page: number }
export type FollowUpContext = { customer?: FollowUpOptions; project?: ProjectFollowUpOptions }

export function targetsUrl(scope: TargetScope, search = '', page = 1) {
  const params = new URLSearchParams({ page: String(page) })
  if (search.trim()) params.set('search', search.trim())
  if ('period' in scope) {
    params.set('type', 'customer')
    params.set('date', scope.period.start)
    if (scope.period.kind !== 'week') params.set('kind', scope.period.kind)
    return `/api/marketing-plans/follow-up-targets?${params}`
  }
  params.set('customerId', scope.customerId)
  params.set('result', 'open')
  if (!scope.admin) params.set('mine', 'true')
  return `${projectsBaseUrl}?${params}`
}

// Planned customers are returned on every page and are not included in the paged total.
export function targetChoices<T extends FollowUpTarget>(pages: TargetOptions<T>[]) {
  const items = new Map<string, T>()
  for (const item of pages[0]?.planned ?? []) items.set(item.id, item)
  for (const page of pages) for (const item of page.items) items.set(item.id, item)
  return [...items.values()]
}

export function moreTargets(scope: TargetScope, page: TargetPage) {
  return page.page * ('period' in scope ? 30 : projectsPageSize) < page.total
}

export function onlyProject(first?: TargetPage) {
  return first?.total === 1 && first.items.length === 1 ? first.items[0] : undefined
}

export function outsidePeriod(date: string | null, period: Period) {
  return !!date && (date < period.start || date > period.end)
}

export function hasFollowUpChanges(draft: FollowUpDraft, initialDate: string) {
  return Boolean(draft.date !== initialDate || draft.content || draft.nextPlan || draft.followUpType ||
    draft.breakthroughAchieved !== null || draft.contactIds.length || draft.channelIds.length || Object.keys(draft.channelContacts).length)
}

/** Only the common text and date may travel between customer and project forms. */
export function changeFollowUpType(type: BoardFollowUpType, { date, content, nextPlan }: Pick<FollowUpDraft, 'date' | 'content' | 'nextPlan'>): FollowUpDraft {
  return { date, content, nextPlan, ...followUpSelection(type && type !== 'project' ? type : null) }
}
