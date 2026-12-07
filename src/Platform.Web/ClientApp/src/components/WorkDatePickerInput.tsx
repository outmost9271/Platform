import { DatePickerInput, type DatePickerInputProps } from '@mantine/dates'
import { mdiCalendarBlankOutline, mdiChevronDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { CalendarDay } from '@Components/ui/CalendarDay'
import calendarClasses from '@Styles/CalendarDay.module.css'
import inputClasses from '@Styles/DateInputSurfaces.module.css'
import classes from '@Styles/WorkDatePicker.module.css'

type Props = Omit<DatePickerInputProps, 'renderDay' | 'getDayProps' | 'classNames'> & {
  submittedDates?: readonly string[]
  submittedLabel?: (date: string) => string
  excludeSubmittedDates?: boolean
  inDialog?: boolean
}

// Shared calendar presentation; available dates and status labels come from the caller.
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
      renderDay={(date) => <CalendarDay day={date} status={dates.has(date) ? 'submitted' : undefined} />}
      getDayProps={(date) => ({
        ...(excludeSubmittedDates && dates.has(date) ? { disabled: true } : {}),
        title: dates.has(date) ? submittedLabel?.(date) : undefined,
        'aria-description': dates.has(date) ? submittedLabel?.(date) : undefined,
        style: { '--day-size': 'var(--work-calendar-day-size)' },
      })}
      classNames={{
        input: inDialog ? undefined : inputClasses.inline,
        day: `${calendarClasses.cell} ${calendarClasses.singleCell} ${classes.day}`,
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
