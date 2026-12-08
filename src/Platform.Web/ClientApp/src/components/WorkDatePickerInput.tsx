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
  unavailableLabel?: (date: string, reason: 'before' | 'after') => string
  inDialog?: boolean
}

// Shared calendar presentation; available dates and status labels come from the caller.
export function WorkDatePickerInput({
  submittedDates = [],
  submittedLabel,
  excludeSubmittedDates = false,
  unavailableLabel,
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
      getDayProps={(date) => {
        const help = dates.has(date) ? submittedLabel?.(date)
          : typeof props.minDate === 'string' && date < props.minDate ? unavailableLabel?.(date, 'before')
          : typeof props.maxDate === 'string' && date > props.maxDate ? unavailableLabel?.(date, 'after') : undefined
        return {
          ...(excludeSubmittedDates && dates.has(date) ? { disabled: true } : {}),
          title: help,
          'aria-description': help,
          style: { '--day-size': 'var(--work-calendar-day-size)' },
        }
      }}
      classNames={{
        input: inDialog ? undefined : inputClasses.inlineWorkDate,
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
