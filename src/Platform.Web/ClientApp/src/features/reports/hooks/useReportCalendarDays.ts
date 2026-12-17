import { useTranslation } from 'react-i18next'
import { reportCalendarStatus } from '../model/reportCalendarStatus'
import { formatReportRange, getReportWeek } from '../model/reportDates'
import { guidanceDate, type ReportCalendar } from '../model/reportGuidance'
import type { ReportMode } from '../model/reportModes'
import type { ReportEntry } from '../api/reportsApi'

export function useReportCalendarDays(
  mode: ReportMode,
  today: string | undefined,
  calendar: ReportCalendar | undefined,
  reports: readonly ReportEntry[],
  hour = 0
) {
  const { t, i18n } = useTranslation()
  const status = (day: string) => reportCalendarStatus(mode, day, today, calendar, reports, hour)
  return {
    getAppearance: (day: string) => ({ status: status(day), highlighted: mode === 'weekly' && day === today }),
    getStatusProps: (day: string) => {
      const state = status(day)
      const week = getReportWeek(day)
      const label = state
        ? t(`reports.calendar.${mode}_${state}`, {
            date:
              mode === 'weekly'
                ? formatReportRange(week.start, week.end)
                : guidanceDate(day, today ?? day, i18n.language),
          })
        : undefined
      return {
        title: label,
        'aria-description': label,
        'aria-current': day === today ? ('date' as const) : undefined,
        style: { '--day-size': '2.5rem' },
      }
    },
  }
}
