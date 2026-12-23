import {
  DatePickerInput, MonthPickerInput, QuarterPickerInput, YearPickerInput, useDatesContext,
  type DatePickerInputProps, type MonthPickerInputProps, type QuarterPickerInputProps, type YearPickerInputProps,
} from '@mantine/dates'
import { mdiCalendarBlankOutline, mdiCalendarMonthOutline, mdiCalendarWeekOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import cx from 'clsx'
import { type KeyboardEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import calendarClasses from '@Shared/styles/CalendarDay.module.css'
import inputClasses from '@Shared/styles/DateInputSurfaces.module.css'
import geometry from '@Shared/styles/FieldGeometry.module.css'
import weekClasses from '@Shared/styles/WeekPicker.module.css'
import { getCalendarWeek } from '@Shared/utils/calendarWeek'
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

const headerControlsOrder: DatePickerInputProps['headerControlsOrder'] = ['previous', 'level', 'next']
const zhLabels = { monthLabelFormat: 'YYYY 年 M 月', yearLabelFormat: 'YYYY 年', monthsListFormat: 'M 月' }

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
    const label = `${year}–${year + 9}${zh ? ' 年' : ''}`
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
      quartersList: cx(inputClasses.quarterGrid, custom?.quartersList),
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
      ariaLabels: {
        previousMonth: zh ? '上个月' : 'Previous month', nextMonth: zh ? '下个月' : 'Next month',
        previousYear: zh ? '上一年' : 'Previous year', nextYear: zh ? '下一年' : 'Next year',
        previousDecade: zh ? '前十年' : 'Previous decade', nextDecade: zh ? '后十年' : 'Next decade',
        ...props.ariaLabels,
      },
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
  const { classNames, presets, onChange, ...input } = props
  // WeekPickerInput requires a week-number column for keyboard navigation. Use the
  // seven focusable date columns instead, normalizing only the committed value.
  return <DatePickerInput weekendDays={[]}
    {...(zh && { ...zhLabels, valueFormat: 'YYYY 年 M 月 D 日' })}
    {...input} {...field} withWeekNumbers={false}
    presets={presets?.length ? presets : undefined}
    onChange={(day) => onChange?.(day && !singleDay ? getCalendarWeek(day).start : day)}
    renderDay={renderDay ?? (getDayAppearance ? (day) => <CalendarDay day={day} {...getDayAppearance(day)} /> : undefined)}
    classNames={(...args) => {
      const custom = typeof classNames === 'function' ? classNames(...args) : classNames
      return {
        ...classes(custom),
        month: cx(!singleDay && weekClasses.weekPickerMonth, custom?.month),
        day: cx(calendarClasses.cell, singleDay ? calendarClasses.singleCell : weekClasses.weekPickerDay, custom?.day),
        ...(presets?.length && {
          datePickerRoot: cx(inputClasses.withPresets, custom?.datePickerRoot),
          presetsList: cx(inputClasses.presetsList, custom?.presetsList),
          presetButton: cx(inputClasses.presetButton, custom?.presetButton),
        }),
      }
    }} />
}

/** Period pickers emit the first day of a period, never an intermediate calendar navigation. */
export function YearField({ surface, appearance, classNames, ...props }: YearFieldProps) {
  const { zh, classes, field } = useFieldSurface({ ...props, surface, appearance })
  return <YearPickerInput valueFormat={zh ? zhLabels.yearLabelFormat : 'YYYY'} {...props} {...field}
    classNames={(...args) => classes(typeof classNames === 'function' ? classNames(...args) : classNames)} />
}

// Mantine's quarter list is one row. Vertical arrows follow the visual two-column grid.
function moveQuarterFocus(event: KeyboardEvent<HTMLTableElement>) {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-picker-control]'))
  const index = buttons.findIndex((button) => button.contains(event.target as Node))
  if (index < 0) return
  event.preventDefault()
  event.stopPropagation()
  buttons[index + (event.key === 'ArrowUp' ? -2 : 2)]?.focus()
}

export function QuarterField({ surface, appearance, classNames, attributes, ...props }: QuarterFieldProps) {
  const { zh, classes, field } = useFieldSurface({ ...props, surface, appearance })
  return <QuarterPickerInput valueFormat="YYYY [Q]Q" yearLabelFormat={zh ? zhLabels.yearLabelFormat : 'YYYY'}
    quartersListFormat="[Q]Q" {...props} {...field}
    attributes={{ ...attributes, quartersList: { ...attributes?.quartersList, onKeyDownCapture: moveQuarterFocus } }}
    classNames={(...args) => classes(typeof classNames === 'function' ? classNames(...args) : classNames)} />
}

export function MonthField({ surface, appearance, classNames, ...props }: MonthFieldProps) {
  const { zh, classes, field } = useFieldSurface({ ...props, surface, appearance })
  return <MonthPickerInput valueFormat={zh ? zhLabels.monthLabelFormat : 'MMMM YYYY'} yearLabelFormat={zh ? zhLabels.yearLabelFormat : 'YYYY'}
    monthsListFormat={zh ? zhLabels.monthsListFormat : 'MMM'} {...props} {...field}
    classNames={(...args) => classes(typeof classNames === 'function' ? classNames(...args) : classNames)} />
}
