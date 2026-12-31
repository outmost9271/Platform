import type { ProjectStatus } from '../api/projectApi'
import { includesOpenProjects, projectPeriods, projectQuery, type ProjectFilters } from './projectFilters'

export interface ProjectMetrics {
  count: number
  opportunityAmount: number
}

interface ProjectGroup {
  key: string
  metrics: ProjectMetrics
}

export interface OpenMetrics {
  open: number
  openAmount: number
}

export type ForecastMetric = { amount: number; count: number }
type ForecastTotal = { amount: number | null; count: number }

export interface ForecastQuarter {
  start: string
  performanceGoal: number | null
  grossProfitGoal: number | null
  completed: ForecastTotal
  completedGrossMargin: number | null
  predicted: ForecastTotal
  important: ForecastMetric
  grossProfit: ForecastTotal
  profitBreakdown: { completed: number | null; committed: number; lowRisk: number }
  committed: ForecastMetric
  lowRisk: ForecastMetric
  otherSprint: ForecastMetric
  highRisk: ForecastMetric
  pipeline: ForecastMetric
  gap: number | null
}

export interface ProjectForecast {
  current: ForecastQuarter
  next: ForecastQuarter
  weekNew: ForecastMetric
  monthNew: ForecastMetric
  createdAndWon: ForecastMetric
  nextSigning: ForecastMetric
}

/** Totals cover all matching projects, independent of each lane's current page. */
export interface ProjectBoardData {
  today: string
  forecast: ProjectForecast
  summary: ProjectMetrics & {
    openAmount: number
    contractAmount: number
    highRisk: number
    overdue: number
    unfollowed: number
    pending: number
  }
  months: ProjectGroup[]
  statuses: { key: ProjectStatus; metrics: ProjectMetrics & OpenMetrics }[]
  results: ProjectGroup[]
}

export function isProjectBoard(params: URLSearchParams) {
  return params.get('view') !== 'list'
}

// Intersect with open projects before pagination without changing the shared list/summary filters.
export function laneQuery(status: ProjectStatus, page: number, search: string, filters: ProjectFilters, sprintLowRisk: boolean | null = null) {
  if (!includesOpenProjects(filters) || (filters.projectStatus.length && !filters.projectStatus.includes(status))) return null
  const query = projectQuery(page, search, { ...filters, projectStatus: [status], result: ['open'] })
  return status === 'sprint' && sprintLowRisk !== null ? `${query}&isLowRisk=${sprintLowRisk}` : query
}

export function leadingSigningMonths(months: ProjectGroup[]) {
  return months.toSorted((a, b) => b.metrics.opportunityAmount - a.metrics.opportunityAmount || a.key.localeCompare(b.key)).slice(0, 4)
}

// Narrow the existing scope. A second date dimension cannot be represented by the list's single range.
export function selectSigningMonth(filters: ProjectFilters, key: string): ProjectFilters | null {
  if (filters.from && filters.dateField !== 'expectedSigningDate') return null
  const month = projectPeriods(`${key}-01`).month
  const from = filters.from > month.from ? filters.from : month.from
  const to = filters.to && filters.to < month.to ? filters.to : month.to
  if (from > to) return null
  return { ...filters, dateField: 'expectedSigningDate', from, to }
}
