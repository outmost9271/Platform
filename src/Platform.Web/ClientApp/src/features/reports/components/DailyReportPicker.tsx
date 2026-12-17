import type { ReactNode } from 'react'
import { DateField } from '@Components/ui/DateField'
import { formatReportDate, reportDateFormat } from '../model/reportDates'
import type { ReportCalendar } from '../model/reportGuidance'
import type { ReportEntry } from '../api/reportsApi'
import { useReportCalendarDays } from '../hooks/useReportCalendarDays'

export function DailyReportPicker({
  label,
  date,
  today,
  calendar,
  reports,
  hour,
  disabled,
  inDialog,
  onChange,
  onCalendarYearChange,
}: {
  label: ReactNode
  date?: string | null
  today?: string
  calendar?: ReportCalendar
  reports: readonly ReportEntry[]
  hour: number
  disabled?: boolean
  inDialog?: boolean
  onChange: (day: string) => void
  onCalendarYearChange?: (year: number) => void
}) {
  const days = useReportCalendarDays('daily', today, calendar, reports, hour)
  return (
    <DateField surface={inDialog ? 'default' : 'flush'}
      label={label}
      value={date ?? null}
      disabled={!today || disabled}
      onChange={(value) => {
        if (today && value && value <= today) onChange(value)
      }}
      valueFormat={reportDateFormat}
      maxDate={today}
      getDayAriaLabel={formatReportDate}
      getDayAppearance={days.getAppearance}
      getDayProps={days.getStatusProps}
      onDateChange={(value) => onCalendarYearChange?.(Number(value.slice(0, 4)))}
      popoverProps={inDialog ? { withinPortal: false } : undefined}
    />
  )
}
