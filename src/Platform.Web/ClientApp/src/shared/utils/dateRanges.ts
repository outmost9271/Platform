import dayjs from 'dayjs'
import { getCalendarWeek } from './calendarWeek'

export interface DateRange { from: string; to: string }

export function dateRanges(today: string, throughToday = false) {
  const date = dayjs(today)
  const format = 'YYYY-MM-DD'
  const monthStart = date.startOf('month')
  const quarter = -(date.month() % 3)
  const year = -date.month()
  function months(offset: number, count = 1): DateRange {
    const start = monthStart.add(offset, 'month')
    return { from: start.format(format), to: start.add(count, 'month').subtract(1, 'day').format(format) }
  }
  function week(offset: number): DateRange {
    const { start, end } = getCalendarWeek(date.add(offset, 'week').format(format))
    return { from: start, to: end }
  }
  const current = (range: DateRange) => throughToday ? { ...range, to: today } : range
  return {
    year: current(months(year, 12)), previousYear: months(year - 12, 12), nextYear: months(year + 12, 12),
    quarter: current(months(quarter, 3)), previousQuarter: months(quarter - 3, 3), nextQuarter: months(quarter + 3, 3),
    month: current(months(0)), previousMonth: months(-1), nextMonth: months(1),
    week: current(week(0)), previousWeek: week(-1), nextWeek: week(1),
    today: { from: today, to: today },
  }
}

export function validRangeDay(value: string, max: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-02' || value > max) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
