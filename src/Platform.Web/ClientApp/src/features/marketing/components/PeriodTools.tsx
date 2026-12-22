import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { DateField, MonthField, QuarterField, YearField, type DateFieldProps } from '@Shared/ui/DateField'
import calendar from '@Shared/styles/WeekPicker.module.css'
import { periodFor, type PlanKind } from '../model/plans'

export function PeriodTools({ kind, date, today, maxDate, change, onPickerChange, toolbar = false, autoFocus = !toolbar }: {
  kind: PlanKind; date: string; today: string; maxDate?: string; change: (date: string) => void
  onPickerChange?: (opened: boolean) => void; toolbar?: boolean; autoFocus?: boolean
}) {
  const text = useBilingualText()
  const { start, end } = periodFor(kind, date)
  const popoverProps: DateFieldProps['popoverProps'] = {
    withinPortal: true, onOpen: () => onPickerChange?.(true), onClose: () => onPickerChange?.(false),
    middlewares: { flip: { fallbackPlacements: ['top-start', 'right', 'left'] } },
  }
  const field = {
    label: toolbar ? undefined : text('计划周期', 'Plan period'), 'data-autofocus': autoFocus || undefined,
    w: toolbar ? 288 : undefined, maw: '100%',
    appearance: toolbar ? 'toolbar' as const : undefined, popoverProps, allowDeselect: false, value: start,
    minDate: '1000-01-01', maxDate,
    onChange: (value: string | null) => { if (value) change(value) },
  }
  if (kind === 'week') return <DateField {...field} dayLayout="continuous" aria-label={text('选择计划周', 'Select week')}
    firstDayOfWeek={1} hideOutsideDates={false} withCellSpacing={false}
    valueFormatter={() => `${start} – ${end}`} getDayAriaLabel={(day) => day}
    getDayAppearance={(day) => ({ highlighted: day === today })}
    getDayProps={(day) => ({ selected: day >= start && day <= end, 'aria-current': day === today ? 'date' : undefined })}
    classNames={{ month: calendar.weekPickerMonth, monthRow: calendar.weekPickerRow, day: calendar.weekPickerDay }} />

  const current = periodFor(kind, today).start
  const cell = (day: string) => ({ 'aria-current': day === current ? 'date' as const : undefined, 'aria-pressed': day === start })
  if (kind === 'year') return <YearField {...field} aria-label={text('选择计划年', 'Select year')} getYearControlProps={cell} />
  if (kind === 'quarter') return <QuarterField {...field} aria-label={text('选择计划季度', 'Select quarter')} getQuarterControlProps={cell} />
  return <MonthField {...field} aria-label={text('选择计划月', 'Select month')} getMonthControlProps={cell} />
}
