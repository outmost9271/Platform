import { DatePickerInput, MonthPickerInput, useDatesContext, type DatePickerInputProps, type MonthPickerInputProps } from '@mantine/dates'
import { mdiCalendarBlankOutline, mdiCalendarMonthOutline, mdiCalendarWeekOutline, mdiChevronDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import calendarClasses from '@Shared/styles/CalendarDay.module.css'
import inputClasses from '@Shared/styles/DateInputSurfaces.module.css'
import geometry from '@Shared/styles/FieldGeometry.module.css'
import { CalendarDay, type CalendarDayStatus } from './CalendarDay'

type FieldSurface = {
  surface?: 'default' | 'square' | 'flush'
  /** Overrides trigger dimensions only; popup styling still follows surface. */
  appearance?: 'toolbar'
}

export type DateFieldProps = DatePickerInputProps & FieldSurface & {
  dayLayout?: 'single' | 'continuous'
  getDayAppearance?: (day: string) => { status?: CalendarDayStatus; highlighted?: boolean }
}

export type MonthFieldProps = MonthPickerInputProps & FieldSurface

/** Both calendars share the trigger, clearing semantics and popup bounds. */
function useFieldSurface({ surface = 'default', appearance, clearButtonProps, popoverProps, ...props }: DateFieldProps | MonthFieldProps, icon: string) {
  const { t } = useTranslation()
  const fieldName = props['aria-label'] ?? (typeof props.label === 'string' ? props.label : undefined)
  const popupClasses = popoverProps?.classNames
  const input = surface === 'flush' ? inputClasses.flush
    : appearance === 'toolbar' ? geometry.toolbar
      : surface === 'square' ? inputClasses.square : undefined
  const popup: DatePickerInputProps['popoverProps'] = {
    ...(surface !== 'default' ? { radius: 0, styles: { dropdown: { border: 0 } } } : {}),
    // A non-portalled calendar shares the modal's stacking context with its sticky header.
    ...(popoverProps?.withinPortal === false ? { zIndex: 1001 } : {}),
    ...popoverProps,
    classNames: (theme, componentProps, context) => {
      const custom = typeof popupClasses === 'function' ? popupClasses(theme, componentProps, context) : popupClasses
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
  }
  return {
    input,
    field: {
      leftSection: props.leftSection === undefined ? <Icon path={icon} size={0.72} aria-hidden="true" /> : props.leftSection,
      rightSection: props.rightSection === undefined ? <Icon path={mdiChevronDown} size={0.72} aria-hidden="true" /> : props.rightSection,
      rightSectionPointerEvents: props.rightSectionPointerEvents ?? 'none',
      clearButtonProps: {
        'aria-label': t('common.button.clear', { defaultValue: '清除选择' }),
        'aria-description': fieldName,
        ...clearButtonProps,
      },
      radius: surface === 'flush' ? 0 : props.radius,
      popoverProps: popup,
    },
  }
}

/** Calendar shell only: callers own limits, status, selection and popup mounting. */
export function DateField({ surface, appearance, dayLayout = 'single', classNames, getDayAppearance, renderDay, ...props }: DateFieldProps) {
  const singleDay = dayLayout === 'single'
  const { input, field } = useFieldSurface({ ...props, surface, appearance }, singleDay ? mdiCalendarBlankOutline : mdiCalendarWeekOutline)
  return (
    <DatePickerInput
      weekendDays={[]}
      {...props}
      {...field}
      renderDay={renderDay ?? ((day) => <CalendarDay day={day} {...getDayAppearance?.(day)} />)}
      classNames={(theme, componentProps, context) => {
        const custom = typeof classNames === 'function' ? classNames(theme, componentProps, context) : classNames
        return {
          ...custom,
          input: [input, custom?.input].filter(Boolean).join(' '),
          day: [calendarClasses.cell, singleDay && calendarClasses.singleCell, custom?.day].filter(Boolean).join(' '),
        }
      }}
    />
  )
}

/** A month selection emits its first day; browsing years does not change the value. */
export function MonthField({ surface, appearance, classNames, ariaLabels, ...props }: MonthFieldProps) {
  const { input, field } = useFieldSurface({ ...props, surface, appearance }, mdiCalendarMonthOutline)
  const zh = useDatesContext().getLocale(props.locale).startsWith('zh')
  return (
    <MonthPickerInput
      valueFormat={zh ? 'YYYY年M月' : 'MMMM YYYY'}
      yearLabelFormat={zh ? 'YYYY年' : 'YYYY'}
      monthsListFormat={zh ? 'M月' : 'MMM'}
      ariaLabels={{
        previousYear: zh ? '上一年' : 'Previous year', nextYear: zh ? '下一年' : 'Next year',
        previousDecade: zh ? '前十年' : 'Previous decade', nextDecade: zh ? '后十年' : 'Next decade',
        ...ariaLabels,
      }}
      {...props}
      {...field}
      classNames={(theme, componentProps, context) => {
        const custom = typeof classNames === 'function' ? classNames(theme, componentProps, context) : classNames
        return {
          ...custom,
          input: [input, custom?.input].filter(Boolean).join(' '),
          monthsListControl: [inputClasses.monthCell, custom?.monthsListControl].filter(Boolean).join(' '),
        }
      }}
    />
  )
}
