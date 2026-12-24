import dayjs from 'dayjs'
import { getCalendarWeek } from '@Shared/utils/calendarWeek'
import { closedStage, projectAmount } from './workflow'

export const selectionKeys = ['ownerId', 'stage', 'projectType', 'projectStatus', 'result'] as const
export type Selection = typeof selectionKeys[number]
export type ProjectDate = 'expectedSigningDate' | 'createdAt' | 'updatedAt' | 'completedDate'
export type ProjectFilters = Record<Selection, string[]> & {
  mine: boolean
  dateField: ProjectDate
  from: string
  to: string
  minAmount: string
  maxAmount: string
}

export const emptyFilters: ProjectFilters = {
  mine: false, ownerId: [], stage: [], projectType: [], projectStatus: [], result: [],
  dateField: 'expectedSigningDate', from: '', to: '', minAmount: '', maxAmount: '',
}

export function projectPeriods(today: string) {
  const date = dayjs(today)
  const week = getCalendarWeek(today)
  function months(start: number, length: number) {
    const first = date.startOf('month').add(start, 'month')
    return { from: first.format('YYYY-MM-DD'), to: first.add(length, 'month').subtract(1, 'day').format('YYYY-MM-DD') }
  }
  return {
    week: { from: week.start, to: week.end }, month: months(0, 1), nextMonth: months(1, 1),
    quarter: months(-(date.month() % 3), 3), year: months(-date.month(), 12),
  }
}

function matchesStage(stages: string[], outcome: string) {
  return !stages.length || stages.some(stage => (stage === String(closedStage)) === (outcome !== 'open'))
}

// The stage strip is a shortcut. Only discard outcomes that cannot occur in the new selection.
export function selectStage(filters: ProjectFilters, stage: number): ProjectFilters {
  if (!stage) return { ...filters, stage: [], result: [] }
  const value = String(stage)
  const selected = filters.stage.includes(value) ? filters.stage.filter(s => s !== value) : [value]
  return { ...filters, stage: selected, result: filters.result.filter(outcome => matchesStage(selected, outcome)) }
}

export function filterErrors(filters: ProjectFilters, text: (zh: string, en: string) => string) {
  const { from, to, minAmount, maxAmount, result, stage } = filters
  const errors: Partial<Record<'from' | 'to' | 'minAmount' | 'maxAmount' | 'result', string>> = {}
  if (from && !to) errors.to = text('请选择结束日期', 'Select an end date.')
  if (to && !from) errors.from = text('请选择开始日期', 'Select a start date.')
  if (from && to && from > to) errors.to = text('结束日期不能早于开始日期', 'End date must not precede start date.')
  const invalid = text('请输入 1 至 9,999,999,999 的整数', 'Enter an integer from 1 to 9,999,999,999.')
  if (minAmount && projectAmount(minAmount) === null) errors.minAmount = invalid
  if (maxAmount && projectAmount(maxAmount) === null) errors.maxAmount = invalid
  if (!errors.minAmount && !errors.maxAmount && maxAmount && Number(minAmount) > Number(maxAmount)) {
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
  for (const key of selectionKeys) {
    if (key === 'ownerId' && filters.mine) continue
    for (const value of filters[key].toSorted()) params.append(key, value)
  }
  if (filters.from && filters.to) {
    params.set('dateField', filters.dateField)
    params.set('from', filters.from)
    params.set('to', filters.to)
  }
  if (filters.minAmount) params.set('minAmount', filters.minAmount)
  if (filters.maxAmount) params.set('maxAmount', filters.maxAmount)
  return params.toString()
}
