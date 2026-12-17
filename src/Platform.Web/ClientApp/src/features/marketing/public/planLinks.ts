import dayjs from 'dayjs'
import type { Period } from '../model/plans'

const iso = 'YYYY-MM-DD'
export function validDate(date: string | null): date is string {
  return Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(date) && dayjs(date).format(iso) === date)
}

export const planListPath = (workspace: string) => workspace === '/marketing' ? '/marketing?tab=weekly-monthly' : '/projects/plans'

export function entryPath(workspace: string, { kind, start }: Pick<Period, 'kind' | 'start'>, create = false) {
  const list = planListPath(workspace)
  return `${list}${list.includes('?') ? '&' : '?'}${create ? 'create' : 'kind'}=${kind}&date=${start}`
}

// Only restore known workspaces and period values, never an arbitrary return URL.
export function planReturn(source?: { workspace: string; kind: string; start: string }) {
  if (!source || !validDate(source.start) || (source.kind !== 'week' && source.kind !== 'month')) return
  if (source.workspace !== '/marketing' && source.workspace !== '/projects/plans') return
  return entryPath(source.workspace, { kind: source.kind, start: source.start })
}
