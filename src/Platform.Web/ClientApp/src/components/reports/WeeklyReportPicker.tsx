import { DatePickerInput } from '@mantine/dates'
import { mdiCalendarWeekOutline, mdiChevronDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '@Styles/DailyReports.module.css'
import { formatReportDate, formatReportRange, getReportWeek } from './reportDates'

export function WeeklyReportPicker({
  date,
  today,
  disabled,
  inDialog,
  onChange,
}: {
  date?: string
  today?: string
  disabled: boolean
  inDialog: boolean
  onChange: (weekStart: string) => void
}) {
  const { t } = useTranslation()
  const [calendarDate, setCalendarDate] = useState<string>()
  const selectedWeek = date && getReportWeek(date)
  const currentWeek = today && getReportWeek(today)
  // When this week spans two months, open on today's month rather than Monday's month.
  const anchor = selectedWeek && currentWeek && selectedWeek.start === currentWeek.start ? today : date

  return (
    <DatePickerInput
      label={t('reports.create.week')}
      firstDayOfWeek={1}
      weekendDays={[]}
      hideOutsideDates={false}
      withCellSpacing={false}
      value={selectedWeek ? selectedWeek.start : null}
      disabled={disabled || !currentWeek}
      date={calendarDate ?? anchor}
      onClick={() => setCalendarDate(anchor)}
      onDateChange={setCalendarDate}
      onChange={(start) => {
        if (currentWeek && start) {
          const weekStart = getReportWeek(start).start
          if (weekStart <= currentWeek.start) onChange(weekStart)
        }
      }}
      maxDate={currentWeek ? currentWeek.end : undefined}
      valueFormatter={() => (selectedWeek ? formatReportRange(selectedWeek.start, selectedWeek.end) : '')}
      getDayAriaLabel={formatReportDate}
      renderDay={(day) => {
        const dayNumber = Number(day.slice(-2))
        return day === today ? <span className={classes.weekPickerToday}>{dayNumber}</span> : dayNumber
      }}
      getDayProps={(day) => ({
        'aria-current': day === today ? 'date' : undefined,
        selected: Boolean(selectedWeek && getReportWeek(day).start === selectedWeek.start),
        disabled: !currentWeek || getReportWeek(day).start > currentWeek.start,
      })}
      radius={inDialog ? undefined : 0}
      classNames={{
        input: inDialog ? undefined : classes.composerInput,
        month: classes.weekPickerMonth,
        monthRow: classes.weekPickerRow,
        day: classes.weekPickerDay,
      }}
      popoverProps={inDialog ? { withinPortal: false } : { radius: 0, styles: { dropdown: { border: 0 } } }}
      leftSection={<Icon path={mdiCalendarWeekOutline} size={0.72} aria-hidden="true" />}
      rightSection={<Icon path={mdiChevronDown} size={0.72} aria-hidden="true" />}
      rightSectionPointerEvents="none"
    />
  )
}
