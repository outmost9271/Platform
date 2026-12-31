import { wanNumber } from '@Shared/utils/currency'
import { dateRanges as projectPeriods, type DateRange } from '@Shared/utils/dateRanges'
import { closedStage, projectAmount, projectAmountError, type AmountUnit } from './workflow'
export { projectPeriods }

export const selectionKeys = ['ownerId', 'stage', 'projectType', 'projectStatus', 'result'] as const
export type Selection = typeof selectionKeys[number]
export type ProjectDate = 'expectedSigningDate' | 'createdAt' | 'updatedAt' | 'completedDate'
export type ProjectFilters = Record<Selection, string[]> & {
  mine: boolean
  starred: boolean
  dateField: ProjectDate
  from: string
  to: string
  amountUnit: AmountUnit
  minAmount: string
  maxAmount: string
}

export const emptyFilters: ProjectFilters = {
  mine: false, starred: false, ownerId: [], stage: [], projectType: [], projectStatus: [], result: [],
  dateField: 'expectedSigningDate', from: '', to: '', amountUnit: 'yuan', minAmount: '', maxAmount: '',
}

export const projectQuarters = ['Q1', 'Q2', 'Q3', 'Q4'] as const
export type ProjectPeriod = 'year' | typeof projectQuarters[number]

export function quarterOf(day: string) {
  return projectQuarters[Math.floor((Number(day.slice(5, 7)) - 1) / 3)]
}

export function periodRange(year: string, period: ProjectPeriod): DateRange {
  if (period === 'year') return { from: `${year}-01-01`, to: `${year}-12-31` }
  const month = String(projectQuarters.indexOf(period) * 3 + 1).padStart(2, '0')
  return projectPeriods(`${year}-${month}-01`).quarter
}

// Derive the buttons from the applied range, including changes made in the filter dialog.
export function selectedPeriod({ from, to }: DateRange): ProjectPeriod | null {
  if (!from || !to || from.slice(0, 4) !== to.slice(0, 4)) return null
  const { quarter, year } = projectPeriods(from)
  if (from === year.from && to === year.to) return 'year'
  return from === quarter.from && to === quarter.to ? quarterOf(from) : null
}

function matchesStage(stages: string[], outcome: string) {
  return !stages.length || stages.some(stage => (stage === String(closedStage)) === (outcome !== 'open'))
}

export function includesOpenProjects({ result, stage, dateField, from, to }: ProjectFilters) {
  return (!result.length || result.includes('open')) && matchesStage(stage, 'open') &&
    !(dateField === 'completedDate' && from && to)
}

// The stage strip is a shortcut. Only discard outcomes that cannot occur in the new selection.
export function selectStage(filters: ProjectFilters, stage: number): ProjectFilters {
  if (!stage) return { ...filters, stage: [], result: [] }
  const value = String(stage)
  const selected = filters.stage.includes(value) ? filters.stage.filter(s => s !== value) : [value]
  return { ...filters, stage: selected, result: filters.result.filter(outcome => matchesStage(selected, outcome)) }
}

// Keep one unit for both bounds; never round an invalid draft when switching units.
export function convertFilterAmounts(filters: ProjectFilters, amountUnit: AmountUnit) {
  const convert = (raw: string) => {
    if (!raw) return ''
    const yuan = projectAmount(raw, filters.amountUnit)
    if (yuan === null) return null
    return amountUnit === 'wan' ? wanNumber(yuan) : String(yuan)
  }
  const minAmount = convert(filters.minAmount)
  const maxAmount = convert(filters.maxAmount)
  return minAmount === null || maxAmount === null ? null : { amountUnit, minAmount, maxAmount }
}

export function filterErrors(filters: ProjectFilters, text: (zh: string, en: string) => string) {
  const { from, to, minAmount, maxAmount, result, stage } = filters
  const errors: Partial<Record<'from' | 'to' | 'minAmount' | 'maxAmount' | 'result', string>> = {}
  if (from && !to) errors.to = text('请选择结束日期', 'Select an end date.')
  if (to && !from) errors.from = text('请选择开始日期', 'Select a start date.')
  if (from && to && from > to) errors.to = text('结束日期不能早于开始日期', 'End date must not precede start date.')
  const invalid = projectAmountError(text, filters.amountUnit)
  const min = projectAmount(minAmount, filters.amountUnit)
  const max = projectAmount(maxAmount, filters.amountUnit)
  if (minAmount && min === null) errors.minAmount = invalid
  if (maxAmount && max === null) errors.maxAmount = invalid
  if (min !== null && max !== null && min > max) {
    errors.maxAmount = text('最高金额不能低于最低金额', 'Maximum must not be less than minimum.')
  }
  if (result.length && !result.some(outcome => matchesStage(stage, outcome))) {
    errors.result = text('所选结果与阶段不符，请调整其中一项', 'Select an outcome that matches the stage.')
  }
  return errors
}

export function projectQuery(page: number | null, search: string, filters: ProjectFilters) {
  const params = new URLSearchParams()
  if (page !== null) params.set('page', String(page))
  if (search) params.set('search', search)
  if (filters.mine) params.set('mine', 'true')
  if (filters.starred) params.set('starred', 'true')
  for (const key of selectionKeys) {
    if (key === 'ownerId' && filters.mine) continue
    for (const value of filters[key].toSorted()) params.append(key, value)
  }
  if (filters.from && filters.to) {
    params.set('dateField', filters.dateField)
    params.set('from', filters.from)
    params.set('to', filters.to)
  }
  const amounts = convertFilterAmounts(filters, 'yuan')
  if (!amounts) throw new RangeError('Invalid project amount filter')
  if (amounts.minAmount) params.set('minAmount', amounts.minAmount)
  if (amounts.maxAmount) params.set('maxAmount', amounts.maxAmount)
  return params.toString()
}
