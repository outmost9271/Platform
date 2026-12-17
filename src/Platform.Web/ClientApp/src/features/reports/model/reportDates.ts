import dayjs from 'dayjs'
import { getCalendarWeek } from '../../../shared/utils/calendarWeek'
import type { ReportMode } from './reportModes'

export const getReportWeek = getCalendarWeek
export const reportDateFormat = 'YYYY年MM月DD日'

export function formatReportDate(date: string) {
  return dayjs(date).format(reportDateFormat)
}

export function reportPeriodStart(mode: ReportMode, date: string) {
  return mode === 'weekly' ? getReportWeek(date).start : date
}

export function formatReportRange(start: string, end: string) {
  const endFormat = start.slice(0, 4) === end.slice(0, 4) ? 'MM月DD日' : reportDateFormat
  return `${formatReportDate(start)} – ${dayjs(end).format(endFormat)}`
}
