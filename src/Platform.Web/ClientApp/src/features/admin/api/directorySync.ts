import axios from 'axios'
import { moduleMutationOptions, type PagedResponse } from '@Shared/api/moduleApi'

export const syncUrl = '/api/admin/directory-sync'
export const kinds = ['customer', 'channel', 'supplier', 'customerContact', 'channelContact'] as const
export const actions = ['created', 'updated', 'merged', 'skipped', 'unchanged', 'conflict', 'missing'] as const
export const metrics = ['read', 'created', 'updated', 'merged', 'skipped', 'unchanged', 'conflict', 'missing', 'issues'] as const

export type SyncMode = 'preview' | 'apply'
export type SyncPage<T> = PagedResponse<T> & { pageSize: number }

export interface Run {
  id: string
  mode: SyncMode
  trigger: string
  startedAt: string
  finishedAt: string | null
  status: 'running' | 'succeeded' | 'warning' | 'failed'
  message: string
  counts: ({ kind: typeof kinds[number] } & Record<typeof metrics[number], number>)[]
}

export interface RunPage extends SyncPage<Run> {
  configured: boolean
  intervalHours: number
  requestToken: string
}

export interface Entry {
  runId: string
  mode: SyncMode
  startedAt: string
  kind: typeof kinds[number]
  sourceId: string
  sourceCode: string | null
  name: string
  targetId: string | null
  action: typeof actions[number]
  reason: string
  changes: { field: string; before: string | null; after: string | null }[]
  sourceModifiedAt: string | null
}

export function entriesUrl(page: number, filters: { runId?: string; kind: string; action: string; search: string }) {
  const params = new URLSearchParams({ page: String(page) })
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value)
  return `${syncUrl}/entries?${params}`
}

export async function startSync(mode: SyncMode, token: string) {
  const { data } = await axios.post<{ id: string }>(syncUrl, { mode }, moduleMutationOptions(token))
  return data.id
}
