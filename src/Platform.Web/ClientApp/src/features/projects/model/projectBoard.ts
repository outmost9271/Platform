import type { ProjectStatus } from '../api/projectApi'
import { projectPeriods, projectQuery, type ProjectFilters } from './projectFilters'

/** A board always covers the entire filtered set, never the current list page. */
export interface ProjectMetrics {
  count: number
  customerCount: number
  opportunityAmount: number
  open: number
  openAmount: number
  won: number
  lost: number
  invalid: number
  winRate: number | null
  quotedCount: number
  pending: number
  approvedCount: number
  approvedAmount: number
  quotePairedCount: number
  quotePairedAmount: number
  quoteCostAmount: number
  quoteProfit: number
  quoteMargin: number | null
  contractCount: number
  contractAmount: number
  pairedCount: number
  pairedAmount: number
  costAmount: number
  grossProfit: number
  grossMargin: number | null
  negativeProfitCount: number
  highRisk: number
  highRiskAmount: number
  overdue: number
  overdueAmount: number
  unfollowed: number
}

export interface ProjectGroup {
  key: string
  label: string
  metrics: ProjectMetrics
}

export type Dimension = 'owners' | 'months' | 'types' | 'statuses' | 'stages' | 'results'
export type ProjectBoardData = Record<Dimension, ProjectGroup[]> & { today: string; summary: ProjectMetrics }
export type ProfitBasis = 'contracts' | 'quotes'
export type BoardOptions = { basis: ProfitBasis; unit: 'wan' | 'yuan'; dimension: Dimension }
export const defaultBoardOptions: BoardOptions = { basis: 'contracts', unit: 'wan', dimension: 'owners' }

export function financials(m: ProjectMetrics, basis: ProfitBasis) {
  const contracts = basis === 'contracts'
  const paired = contracts ? m.pairedCount : m.quotePairedCount
  return {
    paired, eligible: contracts ? m.contractCount : m.approvedCount,
    amount: paired ? (contracts ? m.pairedAmount : m.quotePairedAmount) : null,
    cost: paired ? (contracts ? m.costAmount : m.quoteCostAmount) : null,
    profit: paired ? (contracts ? m.grossProfit : m.quoteProfit) : null,
    margin: paired ? (contracts ? m.grossMargin : m.quoteMargin) : null,
  }
}

export const rateText = (value: number | null) => value === null ? '—' : `${value.toFixed(2)}%`

// Never broaden a multi-status filter when reading a column independently.
export function laneQuery(status: ProjectStatus, page: number, search: string, filters: ProjectFilters) {
  if (filters.projectStatus.length && !filters.projectStatus.includes(status)) return null
  return projectQuery(page, search, { ...filters, projectStatus: [status] })
}

export function leadingSigningMonths(months: ProjectGroup[]) {
  return months.toSorted((a, b) => b.metrics.opportunityAmount - a.metrics.opportunityAmount || a.key.localeCompare(b.key)).slice(0, 4)
}

// Narrow the existing scope. A second date dimension cannot be represented by the list's single range.
export function boardDrill(filters: ProjectFilters, dimension: Dimension, key: string): ProjectFilters | null {
  if (dimension === 'months') {
    if (filters.from && filters.dateField !== 'expectedSigningDate') return null
    const month = projectPeriods(`${key}-01`).month
    const from = filters.from > month.from ? filters.from : month.from
    const to = filters.to && filters.to < month.to ? filters.to : month.to
    if (from > to) return null
    return { ...filters, dateField: 'expectedSigningDate', from, to }
  }
  if (dimension === 'owners') return { ...filters, mine: false, ownerId: [key] }
  const field = { stages: 'stage', results: 'result', types: 'projectType', statuses: 'projectStatus' }[dimension]
  return { ...filters, [field]: [key] }
}
