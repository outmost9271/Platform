import dayjs from 'dayjs'
import type { Period } from '../model/plans'

const iso = 'YYYY-MM-DD'
export function validDate(date: string | null): date is string {
  return Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(date) && dayjs(date).format(iso) === date)
}

export const planWorkspace = '/marketing'
export const planListPath = `${planWorkspace}?tab=weekly-monthly`

export function entryPath({ kind, start }: Pick<Period, 'kind' | 'start'>, create = false) {
  return `${planListPath}&${create ? 'create' : 'kind'}=${kind}&date=${start}`
}

// Only restore a validated period in the marketing workspace, never an arbitrary return URL.
export function planReturn(source?: { workspace: string; kind: string; start: string }) {
  if (source?.workspace !== planWorkspace || !validDate(source.start) || (source.kind !== 'week' && source.kind !== 'month')) return
  return entryPath({ kind: source.kind, start: source.start })
}
