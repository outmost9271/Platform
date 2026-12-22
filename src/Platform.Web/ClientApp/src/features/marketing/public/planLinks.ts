import dayjs from 'dayjs'
import { boardUrl, plansUrl } from '../api/marketingPlansApi'
import { isPlanKind, type Period } from '../model/plans'

const iso = 'YYYY-MM-DD'
export function validDate(date: string | null): date is string {
  return Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(date) && dayjs(date).format(iso) === date)
}

export type PlanTab = 'personal' | 'team' | 'weekly-monthly'
export const planWorkspace = '/marketing'
export const planListPath = `${planWorkspace}?tab=weekly-monthly`

export function planTabParams(tab: PlanTab, date: string | null, kind: string | null = null) {
  const params = new URLSearchParams()
  if (tab !== 'personal') params.set('tab', tab)
  if (tab === 'weekly-monthly') return params
  if (isPlanKind(kind) && kind !== 'week') params.set('kind', kind)
  if (validDate(date)) params.set('date', date)
  return params
}

/** Follow-ups can change progress for any period and the board details. The open board refreshes itself. */
export function affectedPlanProgress(key: unknown) {
  const url = Array.isArray(key) ? key[0] : key
  return typeof url === 'string' && (url.startsWith(`${plansUrl}?kind=`) || url.startsWith(`${boardUrl}/details?`))
}

export function entryPath({ kind, start }: Pick<Period, 'kind' | 'start'>, create = false) {
  return `${planListPath}&${create ? 'create' : 'kind'}=${kind}&date=${start}`
}

// Only restore a validated period in the marketing workspace, never an arbitrary return URL.
export function planReturn(source?: { workspace: string; kind: string; start: string; review?: boolean }) {
  if (source?.workspace !== planWorkspace || !validDate(source.start) || !isPlanKind(source.kind)) return
  return entryPath({ kind: source.kind, start: source.start }) + (source.review === true ? '&review=1' : '')
}
