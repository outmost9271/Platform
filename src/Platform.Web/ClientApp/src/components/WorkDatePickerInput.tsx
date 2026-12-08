import { useTranslation } from 'react-i18next'
import { DateField, type DateFieldProps } from '@Components/ui/DateField'
import classes from '@Styles/WorkDatePicker.module.css'

type Props = Omit<DateFieldProps, 'renderDay' | 'getDayProps' | 'classNames' | 'getDayAppearance' | 'dayLayout' | 'surface'> & {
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
    <DateField
      {...props}
      surface={inDialog ? 'default' : 'square'}
      placeholder={props.placeholder ?? t('common.date_picker.placeholder')}
      valueFormat="YYYY年MM月DD日"
      getDayAriaLabel={(date) => date}
      getDayAppearance={(date) => ({ status: dates.has(date) ? 'submitted' : undefined })}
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
      classNames={{ day: classes.day }}
      popoverProps={{
        // A portal keeps the calendar above sticky modal headers and outside scroll clipping.
        withinPortal: true,
        position: 'bottom-start',
        middlewares: { flip: true, shift: { padding: 12 } },
        ...popoverProps,
      }}
    />
  )
}
