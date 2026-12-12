import { DatePickerInput, type DatePickerInputProps } from '@mantine/dates'
import { mdiCalendarBlankOutline, mdiCalendarWeekOutline, mdiChevronDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import calendarClasses from '@Styles/CalendarDay.module.css'
import inputClasses from '@Styles/DateInputSurfaces.module.css'
import geometry from '@Styles/FieldGeometry.module.css'
import { CalendarDay, type CalendarDayStatus } from './CalendarDay'

export type DateFieldProps = DatePickerInputProps & {
  surface?: 'default' | 'square' | 'flush'
  /** Overrides trigger dimensions only; popup styling still follows surface. */
  appearance?: 'toolbar'
  dayLayout?: 'single' | 'continuous'
  getDayAppearance?: (day: string) => { status?: CalendarDayStatus; highlighted?: boolean }
}

/** Calendar shell only: callers own limits, status, selection and popup mounting. */
export function DateField({
  surface = 'default',
  appearance,
  dayLayout = 'single',
  classNames,
  clearButtonProps,
  popoverProps,
  getDayAppearance,
  renderDay,
  ...props
}: DateFieldProps) {
  const { t } = useTranslation()
  const fieldName = props['aria-label'] ?? (typeof props.label === 'string' ? props.label : undefined)
  const popupClasses = popoverProps?.classNames
  const input = surface === 'flush' ? inputClasses.flush
    : appearance === 'toolbar' ? geometry.toolbar
      : surface === 'square' ? inputClasses.square : undefined
  const singleDay = dayLayout === 'single'
  const calendarIcon = singleDay ? mdiCalendarBlankOutline : mdiCalendarWeekOutline
  return (
    <DatePickerInput
      weekendDays={[]}
      leftSection={<Icon path={calendarIcon} size={0.72} aria-hidden="true" />}
      rightSection={<Icon path={mdiChevronDown} size={0.72} aria-hidden="true" />}
      rightSectionPointerEvents="none"
      {...props}
      clearButtonProps={{
        'aria-label': t('common.button.clear', { defaultValue: '清除选择' }),
        'aria-description': fieldName,
        ...clearButtonProps,
      }}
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
        // A non-portalled calendar shares the modal's stacking context with its sticky header.
        ...(popoverProps?.withinPortal === false ? { zIndex: 1001 } : {}),
        ...popoverProps,
        classNames: (theme, popup, context) => {
          const custom = typeof popupClasses === 'function' ? popupClasses(theme, popup, context) : popupClasses
          return { ...custom, dropdown: [inputClasses.dropdown, custom?.dropdown].filter(Boolean).join(' ') }
        },
        middlewares: {
          flip: true,
          shift: { padding: 8, crossAxis: true },
          size: {
            padding: 8,
            apply: ({ elements, availableWidth, availableHeight }) => {
              const { style } = elements.floating
              style.setProperty('--calendar-width', `${Math.floor(availableWidth)}px`)
              style.setProperty('--calendar-height', `${Math.floor(availableHeight)}px`)
            },
          },
          ...popoverProps?.middlewares,
        },
      }}
    />
  )
}
