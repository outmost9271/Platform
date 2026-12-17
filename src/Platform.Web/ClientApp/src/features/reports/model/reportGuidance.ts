import dayjs from 'dayjs'
import { getReportWeek } from './reportDates'
import type { ReportMode } from './reportModes'
import type { ReportEntry } from '../api/reportsApi'

export interface ReportCalendar {
  serverTime: number
  trackingStart: string
  workdays: Record<string, boolean>
}

export interface Reminder {
  key: string
  values?: Record<string, string>
}

export const shiftDate = (date: string, days: number) => dayjs(date).add(days, 'day').format('YYYY-MM-DD')

export function chinaClock(milliseconds: number) {
  const china = new Date(milliseconds + 8 * 60 * 60 * 1000)
  return { today: china.toISOString().slice(0, 10), hour: china.getUTCHours() }
}

export function guidanceDate(date: string, today: string, locale = 'zh-CN', weekdayInParentheses = true) {
  const value = new Date(`${date}T00:00:00Z`)
  const options: Intl.DateTimeFormatOptions = {
    ...(date.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' as const } : {}),
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }
  if (locale.startsWith('zh')) {
    const dateLabel = new Intl.DateTimeFormat(locale, options).format(value)
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(value)
    return weekdayInParentheses ? `${dateLabel}（${weekday}）` : `${dateLabel} ${weekday}`
  }
  return new Intl.DateTimeFormat(locale, { ...options, weekday: 'long' }).format(value)
}

export function reportReferenceDate(date: string, locale = 'zh-CN') {
  return guidanceDate(date, date, locale, false)
}

/** Strictly earlier reporting period, never submission order, and never another report type. */
export function previousReport(reports: readonly ReportEntry[], mode: ReportMode, period: string) {
  return reports
    .filter((report) => report.mode === mode && report.date < period)
    .sort((a, b) => b.date.localeCompare(a.date))[0]
}

/** A draft reference is displayable only while its source still exists in the current workspace. */
export function reportReferenceSource(
  reports: readonly ReportEntry[],
  mode: ReportMode,
  period: string,
  sourceDate: string | undefined | null,
  _currentGoal?: string
) {
  if (!sourceDate || sourceDate >= period) return undefined
  return reports.find(
    (report) => report.mode === mode && report.date === sourceDate && (mode === 'daily' || report.nextGoal.trim())
  )?.date
}

export function reportReminders({
  mode,
  period,
  editing,
  today,
  hour,
  calendar,
  reports,
  locale,
}: {
  mode: ReportMode
  period: string
  editing: boolean
  today: string
  hour: number
  calendar?: ReportCalendar
  reports: readonly ReportEntry[]
  locale?: string
}): Reminder[] {
  if (editing) return []
  const label = (date: string) => guidanceDate(date, today, locale)
  if (mode === 'daily' && period !== today) {
    if (period > today) return []
    if (calendar?.workdays[period] === undefined)
      return [{ key: 'selected_calendar_unavailable', values: { selected: label(period) } }]
    return calendar.workdays[period] ? [] : [{ key: 'selected_rest', values: { selected: label(period) } }]
  }
  if (mode === 'weekly' && period !== getReportWeek(today).start) return []
  const unknown: Reminder = { key: 'calendar_unavailable', values: { today: label(today) } }
  if (!calendar) return [unknown]
  const hasReport = (type: ReportMode, date: string) => reports.some((r) => r.mode === type && r.date === date)
  const eligible = (date: string) => date >= calendar.trackingStart
  if (mode === 'daily') {
    const working = calendar.workdays[today]
    if (working === undefined) return [unknown]
    if (working && hour >= 14) return []
    let previous = shiftDate(today, -1)
    for (let count = 0; count < 370; count++, previous = shiftDate(previous, -1)) {
      if (calendar.workdays[previous] === undefined) return [unknown]
      if (!calendar.workdays[previous]) continue
      if (!eligible(previous)) return []
      const values = { today: label(today), previous: guidanceDate(previous, today, locale, false) }
      if (working) return hasReport('daily', previous) ? [] : [{ key: 'daily_missing', values }]
      return [{ key: hasReport('daily', previous) ? 'daily_rest' : 'daily_rest_missing', values }]
    }
    return [unknown]
  }
  const week = getReportWeek(today)
  const weekDays = Array.from({ length: 7 }, (_, index) => shiftDate(week.start, index))
  if (weekDays.some((day) => calendar.workdays[day] === undefined)) return [unknown]
  const hasWorkday = weekDays.some((day) => calendar.workdays[day])
  const result: Reminder[] = []
  const previousStart = shiftDate(week.start, -7)
  const previousDays = Array.from({ length: 7 }, (_, index) => shiftDate(previousStart, index))
  const eligibleDays = previousDays.filter(eligible)
  if (eligibleDays.length && !hasReport('weekly', previousStart)) {
    if (eligibleDays.some((day) => calendar.workdays[day] === undefined)) result.push(unknown)
    else if (eligibleDays.some((day) => calendar.workdays[day]))
      result.push({
        key: hasWorkday ? 'weekly_missing' : 'weekly_rest_missing',
        values: {
          today: label(today),
          start: label(previousStart),
          end: label(shiftDate(previousStart, 6)),
        },
      })
  }
  return result
}
