import { ActionIcon, Button, Group, Stack, Text, Tooltip } from '@mantine/core'
import { mdiChevronLeft, mdiChevronRight } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { AppSelect } from '@Shared/ui/AppSelect'
import { DateField, MonthField, type DateFieldProps } from '@Shared/ui/DateField'
import calendar from '@Shared/styles/WeekPicker.module.css'
import { periodFor, planKinds, shiftDate, type Period, type PlanKind } from '../model/plans'

// Check the normalized start, not the clicked day: a week belongs to its Monday's month.
export function withinParent(period: Period, parent?: Period) {
  return !parent || (planKinds[planKinds.indexOf(parent.kind) + 1] === period.kind &&
    period.start >= parent.start && period.start <= parent.end)
}

export function PeriodTools({ kind, date, today, parent, change, onPickerChange, toolbar = false }: {
  kind: PlanKind; date: string; today: string; parent?: Period; change: (date: string) => void
  onPickerChange?: (opened: boolean) => void; toolbar?: boolean
}) {
  const text = useBilingualText()
  const weekly = kind === 'week'
  const { start, end } = periodFor(kind, date)
  const current = today >= start && today <= end
  const allowed = (day: string) => !parent || withinParent(periodFor(kind, day), parent)
  const year = Number(start.slice(0, 4))
  const quarter = kind === 'quarter'
  const popoverProps: DateFieldProps['popoverProps'] = {
    withinPortal: true, onOpen: () => onPickerChange?.(true), onClose: () => onPickerChange?.(false),
    middlewares: { flip: { fallbackPlacements: ['top-start', 'right', 'left'] } },
  }
  const arrowSize = toolbar ? 'var(--app-toolbar-field-size)' : 'var(--app-form-field-size)'
  function arrow(step: -1 | 1) {
    const previous = step < 0
    const next = shiftDate(kind, date, step)
    const label = {
      year: previous ? text('上一年', 'Previous year') : text('下一年', 'Next year'),
      quarter: previous ? text('上一季度', 'Previous quarter') : text('下一季度', 'Next quarter'),
      month: previous ? text('上个月', 'Previous month') : text('下个月', 'Next month'),
      week: previous ? text('上一周', 'Previous week') : text('下一周', 'Next week'),
    }[kind]
    return <Tooltip label={label}>
      <ActionIcon type="button" w={arrowSize} h={arrowSize} flex="none" variant="default" aria-label={label}
        disabled={!allowed(next)} onClick={() => change(next)}>
        <Icon path={previous ? mdiChevronLeft : mdiChevronRight} size={0.85} aria-hidden="true" />
      </ActionIcon>
    </Tooltip>
  }
  const reset = !current && allowed(today) && <Button type="button" variant="subtle" size="compact-sm" h={toolbar ? 'var(--app-toolbar-field-size)' : undefined}
    onClick={() => change(today)}>
    {{ year: text('回到今年', 'This year'), quarter: text('回到本季度', 'This quarter'),
      month: text('回到本月', 'This month'), week: text('回到本周', 'This week') }[kind]}
  </Button>
  const field = { flex: 1, 'data-autofocus': !toolbar || undefined, appearance: toolbar ? 'toolbar' as const : undefined, popoverProps }
  const select = {
    appearance: field.appearance, allowDeselect: false, flex: 1, miw: 0,
    onDropdownOpen: popoverProps.onOpen, onDropdownClose: popoverProps.onClose,
  }
  const controls = <Group gap="xs" wrap="nowrap" maw="100%" w={toolbar ? weekly ? 380 : quarter ? 320 : 280 : undefined}>
      {arrow(-1)}
      {weekly ? <DateField key={date} {...field} dayLayout="continuous" aria-label={text('选择计划周', 'Select week')}
        firstDayOfWeek={1} hideOutsideDates={false} withCellSpacing={false} value={date} allowDeselect={false}
        date={parent?.start} level={parent ? 'month' : undefined} maxLevel={parent ? 'month' : undefined}
        headerControlsOrder={parent ? ['level'] : undefined} excludeDate={parent ? (day) => !allowed(day) : undefined}
        valueFormatter={() => `${start} – ${end}`} getDayAriaLabel={(day) => day}
        getDayAppearance={(day) => ({ highlighted: day === today })}
        getDayProps={(day) => ({ selected: day >= start && day <= end, 'aria-current': day === today ? 'date' : undefined })}
        classNames={{ month: calendar.weekPickerMonth, monthRow: calendar.weekPickerRow, day: calendar.weekPickerDay }}
        onChange={(value) => { if (value) change(value) }} />
        : kind === 'month' ? <MonthField {...field} aria-label={text('选择计划月', 'Select month')}
          value={start} allowDeselect={false} date={parent?.start} maxLevel={parent ? 'year' : undefined}
          minDate={parent?.start} maxDate={parent?.end}
          getMonthControlProps={(month) => ({ 'aria-current': month.slice(0, 7) === today.slice(0, 7) ? 'date' : undefined,
            'aria-pressed': month === start })}
          onChange={(value) => { if (value) change(value) }} /> : <>
          {!parent && <AppSelect {...select} data-autofocus={!toolbar || undefined} aria-label={text('选择计划年', 'Select year')}
            value={String(year)} data={Array.from({ length: 21 }, (_, i) => year - 10 + i).filter((y) => y >= 1000 && y < 9999)
              .map((y) => ({ value: String(y), label: text(`${y}年`, String(y)) }))}
            onChange={(value) => { if (value) change(value + start.slice(4)) }} />}
          {quarter && <AppSelect {...select} data-autofocus={parent && !toolbar ? true : undefined}
            aria-label={text('选择计划季度', 'Select quarter')} value={start.slice(5, 7)}
            data={['01', '04', '07', '10'].map((value, i) => ({ value, label: text(`第${i + 1}季度`, `Q${i + 1}`) }))}
            onChange={(value) => { if (value) change(`${year}-${value}-01`) }} />}
        </>}
      {arrow(1)}
    </Group>
  if (toolbar) return <>{controls}{reset}</>
  return <Stack gap={6}>
    <Group justify="space-between" mih={26}>
      <Text size="sm" fw={500}>{text('计划周期', 'Plan period')}</Text>
      {reset}
    </Group>
    {controls}
  </Stack>
}
