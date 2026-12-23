import { useResolvedStylesApi } from '@mantine/core'
import {
  DatePickerInput, MonthPickerInput, QuarterPickerInput, WeekPickerInput, YearPickerInput, useDatesContext,
  type DatePickerInputFactory, type DatePickerInputProps, type MonthPickerInputProps, type QuarterPickerInputProps, type YearPickerInputProps,
} from '@mantine/dates'
import { mdiCalendarBlankOutline, mdiCalendarMonthOutline, mdiCalendarWeekOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import cx from 'clsx'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import calendarClasses from '@Shared/styles/CalendarDay.module.css'
import inputClasses from '@Shared/styles/DateInputSurfaces.module.css'
import geometry from '@Shared/styles/FieldGeometry.module.css'
import { AppSelect } from './AppSelect'
import { CalendarDay, type CalendarDayStatus } from './CalendarDay'

type FieldSurface = {
  surface?: 'default' | 'square'
  /** Overrides trigger dimensions only; popup styling still follows surface. */
  appearance?: 'toolbar'
}

export type DateFieldProps = DatePickerInputProps & FieldSurface & {
  dayLayout?: 'single' | 'continuous'
  getDayAppearance?: (day: string) => { status?: CalendarDayStatus; highlighted?: boolean }
}

export type MonthFieldProps = MonthPickerInputProps & FieldSurface
export type QuarterFieldProps = QuarterPickerInputProps & FieldSurface
export type YearFieldProps = YearPickerInputProps & FieldSurface
type PeriodFieldProps = MonthFieldProps | QuarterFieldProps | YearFieldProps

const headerControlsOrder: DatePickerInputProps['headerControlsOrder'] = ['level']

function yearOf(date: string | Date) {
  return typeof date === 'string' ? Number(date.slice(0, 4)) : date.getFullYear()
}

// Recenter the list after a jump so unbounded calendars never need thousands of options.
function decadeTitle(start: string, zh: boolean, { minDate, maxDate }: DateFieldProps | PeriodFieldProps,
  browse: (date: string) => void) {
  const current = yearOf(start)
  const first = minDate ? yearOf(minDate) : 1
  const last = maxDate ? yearOf(maxDate) : 9999
  const options = []
  for (let year = Math.max(0, current - 100); year <= Math.min(last, current + 100); year += 10) {
    if (year + 9 < first) continue
    const label = `${year}–${year + 9}${zh ? '年' : ''}`
    options.push({ value: String(year), label })
  }
  if (options.length === 1) return options[0].label
  return <AppSelect aria-label={zh ? '年份范围' : 'Year range'} value={String(current)} data={options}
    allowDeselect={false} w="100%" classNames={{ input: inputClasses.decade }} maxDropdownHeight={132}
    comboboxProps={{ withinPortal: false, offset: 4 }}
    onChange={(value) => {
      if (value) browse(`${String(Math.max(first, Number(value))).padStart(4, '0')}-01-01`)
    }} />
}

/** All calendars share the trigger, clearing semantics and popup bounds. */
function useFieldSurface({ surface, appearance, clearButtonProps, popoverProps, ...props }: DateFieldProps | PeriodFieldProps, icon = mdiCalendarMonthOutline) {
  const { t } = useTranslation()
  const zh = useDatesContext().getLocale(props.locale).startsWith('zh')
  // Browsing a decade must not submit a value or affect the next opening.
  const [pageDate, setPageDate] = useState<string>()
  function browse(date: string) {
    if (props.date === undefined) setPageDate(date)
    props.onDateChange?.(date)
  }
  const fieldName = props['aria-label'] ?? (typeof props.label === 'string' ? props.label : undefined)
  const popupClasses = popoverProps?.classNames
  const popup: DatePickerInputProps['popoverProps'] = {
    ...(surface === 'square' ? { radius: 0 } : {}),
    // A non-portalled calendar shares the modal's stacking context with its sticky header.
    ...(popoverProps?.withinPortal === false ? { zIndex: 1001 } : {}),
    ...popoverProps,
    onExitTransitionEnd: () => {
      setPageDate(undefined)
      popoverProps?.onExitTransitionEnd?.()
    },
    classNames: (...args) => {
      const custom = typeof popupClasses === 'function' ? popupClasses(...args) : popupClasses
      return { ...custom, dropdown: cx(inputClasses.dropdown, custom?.dropdown) }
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
  function classes(custom?: Record<string, string | undefined>) {
    return {
      ...custom,
      input: cx(appearance === 'toolbar' && geometry.toolbar, custom?.input),
      calendarHeader: cx(inputClasses.header, custom?.calendarHeader),
      yearsListControl: cx(inputClasses.periodCell, custom?.yearsListControl),
      quartersListControl: cx(inputClasses.periodCell, custom?.quartersListControl),
      monthsListControl: cx(inputClasses.periodCell, custom?.monthsListControl),
    }
  }
  return {
    zh, classes,
    field: {
      variant: props.variant ?? 'filled',
      leftSection: props.leftSection === undefined ? <Icon path={icon} size={0.8} aria-hidden="true" /> : props.leftSection,
      clearButtonProps: {
        'aria-label': t('common.button.clear', { defaultValue: '清除选择' }),
        'aria-description': fieldName,
        ...clearButtonProps,
      },
      headerControlsOrder,
      date: props.date ?? pageDate,
      onDateChange: browse,
      decadeLabelFormat: (start: string) => decadeTitle(start, zh, props, browse),
      popoverProps: popup,
    },
  }
}

/** Business dates, limits and annotations stay with the caller. Mantine owns day/week navigation. */
export function DateField({ surface, appearance, dayLayout = 'single', getDayAppearance, renderDay, ...props }: DateFieldProps) {
  const singleDay = dayLayout === 'single'
  const { zh, classes, field } = useFieldSurface({ ...props, surface, appearance }, singleDay ? mdiCalendarBlankOutline : mdiCalendarWeekOutline)
  const { classNames, vars, presets, ...input } = props
  const { resolvedClassNames: custom } = useResolvedStylesApi<DatePickerInputFactory>({
    // Only merge class slots here. The rendered picker resolves its own Emotion styles.
    classNames, styles: undefined, props: { ...props, ...field, renderDay },
  })
  const hasPresets = Boolean(presets?.length)
  const shared = {
    weekendDays: [],
    ...(zh && { monthLabelFormat: 'YYYY年M月', yearLabelFormat: 'YYYY年', monthsListFormat: 'M月', valueFormat: 'YYYY年M月D日' }),
    ...input,
    ...field,
    presets: hasPresets ? presets : undefined,
    renderDay: renderDay ?? (getDayAppearance ? (day: string) => <CalendarDay day={day} {...getDayAppearance(day)} /> : undefined),
    classNames: {
      ...classes(custom),
      day: cx(calendarClasses.cell, singleDay && calendarClasses.singleCell, custom?.day),
      ...(hasPresets && {
        [singleDay ? 'datePickerRoot' : 'weekPickerRoot']: cx(inputClasses.withPresets, custom?.datePickerRoot),
        presetsList: cx(inputClasses.presetsList, custom?.presetsList),
        presetButton: cx(inputClasses.presetButton, custom?.presetButton),
      }),
    },
  }
  return singleDay ? <DatePickerInput {...shared} vars={vars} /> : <WeekPickerInput<'default'> {...shared} />
}

/** Period pickers emit the first day of a period, never an intermediate calendar navigation. */
export function YearField({ surface, appearance, classNames, ...props }: YearFieldProps) {
  const { zh, classes, field } = useFieldSurface({ ...props, surface, appearance })
  return <YearPickerInput valueFormat={zh ? 'YYYY年' : 'YYYY'} {...props} {...field}
    classNames={(...args) => classes(typeof classNames === 'function' ? classNames(...args) : classNames)} />
}

export function QuarterField({ surface, appearance, classNames, ...props }: QuarterFieldProps) {
  const { zh, classes, field } = useFieldSurface({ ...props, surface, appearance })
  return <QuarterPickerInput valueFormat={zh ? 'YYYY年第Q季度' : '[Q]Q YYYY'} yearLabelFormat={zh ? 'YYYY年' : 'YYYY'}
    quartersListFormat={zh ? '第Q季度' : '[Q]Q'} {...props} {...field}
    classNames={(...args) => classes(typeof classNames === 'function' ? classNames(...args) : classNames)} />
}

export function MonthField({ surface, appearance, classNames, ...props }: MonthFieldProps) {
  const { zh, classes, field } = useFieldSurface({ ...props, surface, appearance })
  return <MonthPickerInput valueFormat={zh ? 'YYYY年M月' : 'MMMM YYYY'} yearLabelFormat={zh ? 'YYYY年' : 'YYYY'}
    monthsListFormat={zh ? 'M月' : 'MMM'} {...props} {...field}
    classNames={(...args) => classes(typeof classNames === 'function' ? classNames(...args) : classNames)} />
}
