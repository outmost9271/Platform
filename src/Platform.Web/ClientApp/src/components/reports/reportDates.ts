import dayjs from 'dayjs'
import type { ReportMode } from './reportModes'

export const reportDateFormat = 'YYYY年MM月DD日'

export function formatReportDate(date: string) {
  return dayjs(date).format(reportDateFormat)
}

export function getReportWeek(date: string) {
  const value = dayjs(date)
  const monday = value.subtract((value.day() + 6) % 7, 'day')
  return { start: monday.format('YYYY-MM-DD'), end: monday.add(6, 'day').format('YYYY-MM-DD') }
}

export function reportPeriodStart(mode: ReportMode, date: string) {
  return mode === 'weekly' ? getReportWeek(date).start : date
}

export function formatReportRange(start: string, end: string) {
  const endFormat = start.slice(0, 4) === end.slice(0, 4) ? 'MM月DD日' : reportDateFormat
  return `${formatReportDate(start)} – ${dayjs(end).format(endFormat)}`
}
