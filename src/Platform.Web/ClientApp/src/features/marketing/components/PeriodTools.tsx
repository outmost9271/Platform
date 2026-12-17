import { ActionIcon, Button, Group, Stack, Text, Tooltip } from '@mantine/core'
import { mdiChevronLeft, mdiChevronRight } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { DateField, MonthField, type DateFieldProps } from '@Shared/ui/DateField'
import calendar from '@Shared/styles/WeekPicker.module.css'
import { periodFor, shiftDate, type PlanKind } from '../model/plans'

export function PeriodTools({ kind, date, today, change, onPickerChange, toolbar = false }: {
  kind: PlanKind; date: string; today: string; change: (date: string) => void
  onPickerChange?: (opened: boolean) => void; toolbar?: boolean
}) {
  const text = useBilingualText()
  const weekly = kind === 'week'
  const { start, end } = periodFor(kind, date)
  const current = today >= start && today <= end
  const popoverProps: DateFieldProps['popoverProps'] = {
    withinPortal: true, onOpen: () => onPickerChange?.(true), onClose: () => onPickerChange?.(false),
    middlewares: { flip: { fallbackPlacements: ['top-start', 'right', 'left'] } },
  }
  const arrowSize = toolbar ? 'var(--app-toolbar-field-size)' : 'var(--app-form-field-size)'
  function arrow(step: -1 | 1) {
    const previous = step < 0
    const label = weekly ? previous ? text('上一周', 'Previous week') : text('下一周', 'Next week')
      : previous ? text('上个月', 'Previous month') : text('下个月', 'Next month')
    return <Tooltip label={label}>
      <ActionIcon type="button" w={arrowSize} h={arrowSize} flex="none" variant="default" aria-label={label} onClick={() => change(shiftDate(kind, date, step))}>
        <Icon path={previous ? mdiChevronLeft : mdiChevronRight} size={0.85} aria-hidden="true" />
      </ActionIcon>
    </Tooltip>
  }
  const reset = !current && <Button type="button" variant="subtle" size="compact-sm" h={toolbar ? 'var(--app-toolbar-field-size)' : undefined}
    onClick={() => change(today)}>
    {weekly ? text('回到本周', 'This week') : text('回到本月', 'This month')}
  </Button>
  const field = { flex: 1, 'data-autofocus': !toolbar || undefined, appearance: toolbar ? 'toolbar' as const : undefined, popoverProps }
  const controls = <Group gap="xs" wrap="nowrap" maw="100%" w={toolbar ? weekly ? 380 : 280 : undefined}>
      {arrow(-1)}
      {weekly ? <DateField key={date} {...field} dayLayout="continuous" aria-label={text('选择计划周', 'Select week')}
        firstDayOfWeek={1} hideOutsideDates={false} withCellSpacing={false} value={date} allowDeselect={false}
        valueFormatter={() => `${start} – ${end}`} getDayAriaLabel={(day) => day}
        getDayAppearance={(day) => ({ highlighted: day === today })}
        getDayProps={(day) => ({ selected: day >= start && day <= end, 'aria-current': day === today ? 'date' : undefined })}
        classNames={{ month: calendar.weekPickerMonth, monthRow: calendar.weekPickerRow, day: calendar.weekPickerDay }}
        onChange={(value) => { if (value) change(value) }} />
        : <MonthField {...field} aria-label={text('选择计划月', 'Select month')}
          value={start} allowDeselect={false}
          getMonthControlProps={(month) => ({ 'aria-current': month.slice(0, 7) === today.slice(0, 7) ? 'date' : undefined,
            'aria-pressed': month === start })}
          onChange={(value) => { if (value) change(value) }} />}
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
