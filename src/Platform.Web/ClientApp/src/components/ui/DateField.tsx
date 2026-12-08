import { DatePickerInput, type DatePickerInputProps } from '@mantine/dates'
import { mdiCalendarBlankOutline, mdiCalendarWeekOutline, mdiChevronDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import calendarClasses from '@Styles/CalendarDay.module.css'
import inputClasses from '@Styles/DateInputSurfaces.module.css'
import { CalendarDay, type CalendarDayStatus } from './CalendarDay'

export type DateFieldProps = DatePickerInputProps & {
  surface?: 'default' | 'square' | 'flush'
  dayLayout?: 'single' | 'continuous'
  getDayAppearance?: (day: string) => { status?: CalendarDayStatus; highlighted?: boolean }
}

/** Calendar shell only: callers own limits, status, selection and popup mounting. */
export function DateField({
  surface = 'default',
  dayLayout = 'single',
  classNames,
  popoverProps,
  getDayAppearance,
  renderDay,
  ...props
}: DateFieldProps) {
  const input = surface === 'flush' ? inputClasses.flush : surface === 'square' ? inputClasses.square : undefined
  const singleDay = dayLayout === 'single'
  const calendarIcon = singleDay ? mdiCalendarBlankOutline : mdiCalendarWeekOutline
  return (
    <DatePickerInput
      weekendDays={[]}
      leftSection={<Icon path={calendarIcon} size={0.72} aria-hidden="true" />}
      rightSection={<Icon path={mdiChevronDown} size={0.72} aria-hidden="true" />}
      rightSectionPointerEvents="none"
      {...props}
      radius={surface === 'flush' ? 0 : props.radius}
      renderDay={renderDay ?? ((day) => <CalendarDay day={day} {...getDayAppearance?.(day)} />)}
      classNames={(theme, componentProps, context) => {
        const custom = typeof classNames === 'function' ? classNames(theme, componentProps, context) : classNames
        return {
          ...custom,
          input: [input, custom?.input].filter(Boolean).join(' '),
          day: [calendarClasses.cell, singleDay && calendarClasses.singleCell, custom?.day].filter(Boolean).join(' '),
        }
      }}
      popoverProps={{
        ...(surface !== 'default' ? { radius: 0, styles: { dropdown: { border: 0 } } } : {}),
        ...popoverProps,
      }}
    />
  )
}
