import { useTranslation } from 'react-i18next'
import { ReportCalendarDay } from './ReportCalendarDay'
import { reportCalendarStatus } from './reportCalendarStatus'
import { formatReportRange, getReportWeek } from './reportDates'
import { guidanceDate, type ReportCalendar } from './reportGuidance'
import type { ReportMode } from './reportModes'
import type { ReportEntry } from './reportsApi'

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
    renderDay: (day: string) => (
      <ReportCalendarDay day={day} status={status(day)} today={today} weekly={mode === 'weekly'} />
    ),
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
