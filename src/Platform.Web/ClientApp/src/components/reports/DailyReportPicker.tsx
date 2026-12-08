import { DatePickerInput } from '@mantine/dates'
import { mdiCalendarBlankOutline, mdiChevronDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import calendarClasses from '@Styles/CalendarDay.module.css'
import inputClasses from '@Styles/DateInputSurfaces.module.css'
import { formatReportDate, reportDateFormat } from './reportDates'
import type { ReportCalendar } from './reportGuidance'
import type { ReportEntry } from './reportsApi'
import { useReportCalendarDays } from './useReportCalendarDays'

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
    <DatePickerInput
      label={label}
      weekendDays={[]}
      value={date ?? null}
      disabled={!today || disabled}
      onChange={(value) => {
        if (today && value && value <= today) onChange(value)
      }}
      valueFormat={reportDateFormat}
      maxDate={today}
      getDayAriaLabel={formatReportDate}
      renderDay={days.renderDay}
      getDayProps={days.getStatusProps}
      onDateChange={(value) => onCalendarYearChange?.(Number(value.slice(0, 4)))}
      radius={inDialog ? undefined : 0}
      classNames={{
        input: inDialog ? undefined : inputClasses.inline,
        day: `${calendarClasses.cell} ${calendarClasses.singleCell}`,
      }}
      popoverProps={inDialog ? { withinPortal: false } : { radius: 0, styles: { dropdown: { border: 0 } } }}
      leftSection={<Icon path={mdiCalendarBlankOutline} size={0.72} aria-hidden="true" />}
      rightSection={<Icon path={mdiChevronDown} size={0.72} aria-hidden="true" />}
      rightSectionPointerEvents="none"
    />
  )
}
