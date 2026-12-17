import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DateField } from '@Components/ui/DateField'
import classes from '../DailyReports.module.css'
import weekStyles from '@Shared/styles/WeekPicker.module.css'
import { formatReportDate, formatReportRange, getReportWeek } from '../model/reportDates'
import type { ReportCalendar } from '../model/reportGuidance'
import type { ReportEntry } from '../api/reportsApi'
import { useReportCalendarDays } from '../hooks/useReportCalendarDays'

export function WeeklyReportPicker({
  date,
  today,
  disabled,
  inDialog,
  onChange,
  label,
  calendar,
  reports = [],
  onCalendarYearChange,
  hour = 0,
}: {
  hour?: number
  calendar?: ReportCalendar
  reports?: readonly ReportEntry[]
  onCalendarYearChange?: (year: number) => void
  label?: ReactNode
  date?: string
  today?: string
  disabled: boolean
  inDialog: boolean
  onChange: (weekStart: string) => void
}) {
  const { t } = useTranslation()
  const [calendarDate, setCalendarDate] = useState<string>()
  const { getAppearance, getStatusProps } = useReportCalendarDays('weekly', today, calendar, reports, hour)
  const selectedWeek = date && getReportWeek(date)
  const currentWeek = today && getReportWeek(today)
  // When this week spans two months, open on today's month rather than Monday's month.
  const anchor = selectedWeek && currentWeek && selectedWeek.start === currentWeek.start ? today : date

  return (
    <DateField surface={inDialog ? 'default' : 'flush'} dayLayout="continuous"
      label={label ?? t('reports.create.week')}
      firstDayOfWeek={1}
      hideOutsideDates={false}
      withCellSpacing={false}
      value={selectedWeek ? selectedWeek.start : null}
      disabled={disabled || !currentWeek}
      date={calendarDate ?? anchor}
      onClick={() => setCalendarDate(anchor)}
      onDateChange={(value) => {
        setCalendarDate(value)
        onCalendarYearChange?.(Number(value.slice(0, 4)))
      }}
      onChange={(start) => {
        if (currentWeek && start) {
          const weekStart = getReportWeek(start).start
          if (weekStart <= currentWeek.start) onChange(weekStart)
        }
      }}
      maxDate={currentWeek ? currentWeek.end : undefined}
      valueFormatter={() => (selectedWeek ? formatReportRange(selectedWeek.start, selectedWeek.end) : '')}
      getDayAriaLabel={formatReportDate}
      getDayAppearance={getAppearance}
      getDayProps={(day) => ({
        ...getStatusProps(day),
        'aria-current': day === today ? 'date' : undefined,
        selected: Boolean(selectedWeek && getReportWeek(day).start === selectedWeek.start),
        disabled: !currentWeek || getReportWeek(day).start > currentWeek.start,
      })}
      classNames={{ input: classes.weekRangeInput, month: weekStyles.weekPickerMonth, monthRow: weekStyles.weekPickerRow, day: weekStyles.weekPickerDay }}
      popoverProps={inDialog ? { withinPortal: false } : undefined}
    />
  )
}
