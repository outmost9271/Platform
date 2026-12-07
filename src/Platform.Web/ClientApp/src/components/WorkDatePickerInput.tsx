import { DatePickerInput, type DatePickerInputProps } from '@mantine/dates'
import { mdiCalendarBlankOutline, mdiChevronDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { ReportCalendarDay } from '@Components/reports/ReportCalendarDay'
import calendarClasses from '@Styles/DailyReports.module.css'
import classes from '@Styles/WorkDatePicker.module.css'

type Props = Omit<DatePickerInputProps, 'renderDay' | 'getDayProps' | 'classNames'> & {
  submittedDates?: readonly string[]
  submittedLabel?: (date: string) => string
  excludeSubmittedDates?: boolean
  inDialog?: boolean
}

// Same 40px date cells, 16px corner icons and theme colors as the daily report calendar.
export function WorkDatePickerInput({
  submittedDates = [],
  submittedLabel,
  excludeSubmittedDates = false,
  inDialog = false,
  popoverProps,
  ...props
}: Props) {
  const { t } = useTranslation()
  const dates = new Set(submittedDates)
  return (
    <DatePickerInput
      {...props}
      placeholder={props.placeholder ?? t('common.date_picker.placeholder')}
      weekendDays={[]}
      valueFormat="YYYY年MM月DD日"
      getDayAriaLabel={(date) => date}
      renderDay={(date) => <ReportCalendarDay day={date} status={dates.has(date) ? 'submitted' : undefined} />}
      getDayProps={(date) => ({
        disabled: excludeSubmittedDates && dates.has(date),
        title: dates.has(date) ? submittedLabel?.(date) : undefined,
        'aria-description': dates.has(date) ? submittedLabel?.(date) : undefined,
        style: { '--day-size': 'var(--work-calendar-day-size)' },
      })}
      classNames={{
        input: inDialog ? undefined : classes.input,
        day: `${calendarClasses.calendarDateCell} ${classes.day}`,
      }}
      popoverProps={{
        // A portal keeps the calendar above sticky modal headers and outside scroll clipping.
        withinPortal: true,
        position: 'bottom-start',
        middlewares: { flip: true, shift: { padding: 12 } },
        ...(!inDialog ? { radius: 0, styles: { dropdown: { border: 0 } } } : {}),
        ...popoverProps,
      }}
      leftSection={<Icon path={mdiCalendarBlankOutline} size={0.72} aria-hidden="true" />}
      rightSection={<Icon path={mdiChevronDown} size={0.72} aria-hidden="true" />}
      rightSectionPointerEvents="none"
    />
  )
}
