import { getReportWeek } from './reportDates'
import { shiftDate, type ReportCalendar } from './reportGuidance'
import type { ReportMode } from './reportModes'
import type { ReportEntry } from '../api/reportsApi'

export type CalendarStatus = 'submitted' | 'missing'

/** Weekly state is anchored to Monday, never repeated across seven day cells. */
export function reportCalendarStatus(
  mode: ReportMode,
  day: string,
  today: string | undefined,
  calendar: ReportCalendar | undefined,
  reports: readonly ReportEntry[],
  hour = 0
): CalendarStatus | undefined {
  if (!today || !calendar) return undefined
  if (mode === 'daily') {
    if (day < calendar.registrationDate || day > today) return undefined
    if (reports.some((r) => r.mode === mode && r.date === day)) return 'submitted'
    if (day === today && hour < 18) return undefined
    return calendar.workdays[day] === true ? 'missing' : undefined
  }
  const week = getReportWeek(day)
  if (day !== week.start || week.start > getReportWeek(today).start || week.end < calendar.registrationDate)
    return undefined
  if (reports.some((r) => r.mode === mode && r.date === week.start)) return 'submitted'
  const days = Array.from({ length: 7 }, (_, index) => shiftDate(week.start, index)).filter(
    (date) => date >= calendar.registrationDate
  )
  if (days.some((date) => calendar.workdays[date] === undefined)) return undefined
  const lastWorkday = days.filter((date) => calendar.workdays[date]).at(-1)
  if (!lastWorkday) return undefined
  if (week.start === getReportWeek(today).start && (today < lastWorkday || (today === lastWorkday && hour < 18)))
    return undefined
  return 'missing'
}
