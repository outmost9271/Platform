import type { PagedResponse } from '@Shared/api/moduleApi'
import type { Choice } from './projectApi'

// Source stages, statuses and type labels are not local workflow identifiers.
export interface FxiaokeProject {
  id: string
  sourceId: string
  name: string
  ownerId: string
  ownerName: string
  customerId: string | null
  customerName: string | null
  channelId: string | null
  channelName: string | null
  contacts: string[]
  sourceType: string | null
  projectType: string
  projectStatus: string | null
  stage: string | null
  expectedSigningDate: string | null
  opportunityAmount: number | null
  issue: string
  updatedAt: string
  sourceModifiedAt: string | null
  active: boolean
  fields: { label: string; value: string }[]
}

export interface FxiaokePage extends PagedResponse<FxiaokeProject> {
  pageSize: number
  owners: Choice[]
  stages: string[]
  configured: boolean
}

export const fxiaokeProjectsPath = '/api/admin/directory-sync/projects'

export function fxiaokeProjectsUrl(page: number, search: string, ownerId: string | undefined, stage: string | null, issuesOnly: boolean) {
  const params = new URLSearchParams({ page: String(page), issuesOnly: String(issuesOnly) })
  if (search) params.set('search', search)
  if (ownerId) params.set('ownerId', ownerId)
  if (stage) params.set('stage', stage)
  return `${fxiaokeProjectsPath}?${params}`
}
