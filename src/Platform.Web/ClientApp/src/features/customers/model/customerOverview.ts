import type { ProjectSummary } from '@Features/projects/public/contracts'
import { customerUrl } from '../api/customersApi'
import { customRange, type DetailTab } from './customerDrill'
import type { CustomerFollowUp } from './customerFollowUps'

export const periods = ['all', 'year', 'quarter', 'month', 'custom'] as const
export type Period = (typeof periods)[number]
export type Range = { from: string; to: string }
export type OverviewScope = { period: 'all'; range?: undefined } | { period: Exclude<Period, 'all'>; range: Range }
export type Metric = {
  tab: DetailTab
  filters?: Record<string, string>
  range?: Range
}
export type OpenMetric = (metric: Metric) => void

type ProjectResult = ProjectSummary['result']
export interface OverviewProjects {
  total: number
  amount: number
  results: { result: ProjectResult; count: number; amount: number }[]
  stages: { stage: ProjectSummary['stage']; name: string; count: number }[]
}
export interface OverviewTickets {
  total: number
  active: number
  completed: number
  longestOpenDays: number | null
  recent: number
  levels: { priority: string; active: number; completed: number }[]
}
export interface CustomerOverviewData {
  today: string
  contacts: { total: number; employed: number; notEmployed: number; unknown: number; complete: number }
  projects: OverviewProjects | null
  tickets: OverviewTickets
  followUps: { total: number; thisMonth: number; latest: CustomerFollowUp[] }
}

const day = 86_400_000
const timestamp = (date: string) => Date.parse(`${date}T00:00:00Z`)
export const daysBetween = (start: string, end: string) => (timestamp(end) - timestamp(start)) / day

/** Presets end on the current Beijing business day. The default omits both query bounds. */
export function overviewScope(params: URLSearchParams, today: string): OverviewScope {
  const period = params.get('period')
  if (period === 'custom') {
    const range = customRange(params.get('rangeStart'), params.get('rangeEnd'))
    if (range) return { period, range }
  }
  if (period === 'year' || period === 'quarter' || period === 'month') {
    const month = Number(today.slice(5, 7))
    const start = period === 'year' ? 1 : period === 'quarter' ? Math.floor((month - 1) / 3) * 3 + 1 : month
    return { period, range: { from: `${today.slice(0, 4)}-${String(start).padStart(2, '0')}-01`, to: today } }
  }
  return { period: 'all' }
}

export function overviewUrl(customerId: string, range?: Range) {
  const base = `${customerUrl(customerId)}/overview`
  return range ? `${base}?${new URLSearchParams(range)}` : base
}

/** Rebuild navigation from explicit fields so switching tabs cannot carry an old drill or page. */
export function customerParams(customerId: string, scope: OverviewScope, tab?: DetailTab) {
  const params = new URLSearchParams({ customer: customerId })
  if (tab) params.set('tab', tab)
  if (scope.period !== 'all') params.set('period', scope.period)
  if (scope.period === 'custom') {
    params.set('rangeStart', scope.range.from)
    params.set('rangeEnd', scope.range.to)
  }
  return params
}

export function metricParams(customerId: string, scope: OverviewScope, { tab, filters, range = scope.range }: Metric) {
  const params = customerParams(customerId, scope, tab)
  params.set('drill', '1')
  if (range) {
    params.set('from', range.from)
    params.set('to', range.to)
  }
  for (const [key, value] of Object.entries(filters ?? {})) params.set(key, value)
  return params
}

/** Secondary windows on the board are intersections, never wider than the selected period. */
export function recentRange(today: string, window: 'month' | '30days', range?: Range) {
  const start = window === 'month' ? `${today.slice(0, 7)}-01` : new Date(timestamp(today) - 29 * day).toISOString().slice(0, 10)
  const from = range && range.from > start ? range.from : start
  const to = range && range.to < today ? range.to : today
  return from <= to ? { from, to } : undefined
}

export function rate(part: number, total: number) {
  return total ? `${Math.round((part / total) * 1000) / 10}%` : '—'
}

export function winRate(projects: OverviewProjects) {
  const count = (state: ProjectResult) => projects.results.find((item) => item.result === state)?.count ?? 0
  const won = count('won')
  return rate(won, won + count('lost'))
}
