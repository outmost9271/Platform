import { ActionIcon, Button, CloseButton, Input, InputBase, TextInput, UnstyledButton } from '@mantine/core'
import { DatePicker, DatesProvider, useDatesContext, type CalendarLevel } from '@mantine/dates'
import { mdiCalendarRangeOutline, mdiChevronDoubleLeft, mdiChevronDoubleRight, mdiChevronRight } from '@mdi/js'
import { Icon } from '@mdi/react'
import dayjs from 'dayjs'
import { useState, type Ref } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import calendar from '@Shared/styles/CalendarDay.module.css'
import surfaces from '@Shared/styles/DateInputSurfaces.module.css'
import geometry from '@Shared/styles/FieldGeometry.module.css'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { dateRanges, validRangeDay, type DateRange } from '@Shared/utils/dateRanges'
import { calendarHeaderProps, zhLabels } from './DateField'
import { DraggableModal } from './DraggableModal'
import { FormActions } from './FormActions'
import css from './DateRangeField.module.css'

interface RangeProps {
  value: DateRange
  label: string
}

export function DateRangeTrigger({ value, label, onClick, error, toolbar, ref }: RangeProps & {
  ref?: Ref<HTMLButtonElement>
  onClick: () => void
  error?: string
  toolbar?: boolean
}) {
  const text = useBilingualText()
  const { from, to } = value
  return <InputBase component="button" ref={ref} type="button" pointer variant="filled" aria-haspopup="dialog"
    label={toolbar ? undefined : label} aria-label={label} onClick={onClick} error={error} errorProps={{ role: 'alert' }}
    classNames={{ input: toolbar ? geometry.toolbar : geometry.form }}
    leftSection={<Icon path={mdiCalendarRangeOutline} size={0.85} aria-hidden />}>
    {from || to ? `${from || text('不限', 'Any')}  –  ${to || text('不限', 'Any')}`
      : <Input.Placeholder>{text('开始日期  –  结束日期', 'Start date  –  End date')}</Input.Placeholder>}
  </InputBase>
}

const shortcuts = [
  ['year', '本年度', 'This year'], ['previousYear', '上一年度', 'Last year'], ['nextYear', '下一年度', 'Next year'],
  ['quarter', '本季度', 'This quarter'], ['previousQuarter', '上季度', 'Last quarter'], ['nextQuarter', '下季度', 'Next quarter'],
  ['month', '本月', 'This month'], ['previousMonth', '上月', 'Last month'], ['nextMonth', '下月', 'Next month'],
  ['week', '本周', 'This week'], ['previousWeek', '上周', 'Last week'], ['nextWeek', '下周', 'Next week'],
  ['today', '今天', 'Today'],
] as const

interface DialogProps extends RangeProps {
  onChange: (range: DateRange) => void
  onClose: () => void
  allowPartial?: boolean
  throughToday?: boolean
  maxDate?: string
  today?: string
}

// Mount on open so that cancel, outside click and Escape always discard the tentative selection.
export function DateRangeDialog({ value, label, onChange, onClose, allowPartial, throughToday,
  today = getBusinessToday(), maxDate = '9999-12-30' }: DialogProps) {
  const text = useBilingualText()
  const locale = useDatesContext().getLocale()
  const ranges = dateRanges(today, throughToday)
  const [draft, setDraft] = useState<DateRange>({ from: value.from, to: value.to })
  const [view, setView] = useState(value.from || value.to || today)
  const [level, setLevel] = useState<CalendarLevel>('month')
  // On Mondays a week-to-date and today coincide. Only highlight the chosen shortcut.
  const [preferred, setPreferred] = useState<keyof typeof ranges>('today')
  const matches = (key: keyof typeof ranges) => draft.from === ranges[key].from && draft.to === ranges[key].to
  const active = matches(preferred) ? preferred : shortcuts.find(([key]) => matches(key))?.[0]
  const from = validRangeDay(draft.from, maxDate) ? draft.from : null
  const to = validRangeDay(draft.to, maxDate) ? draft.to : null
  const invalid = (draft.from && !from) || (draft.to && !to)
  const reversed = from && to && from > to
  const ready = !invalid && !reversed && (allowPartial ? from || to : from && to)
  const commit = (range: DateRange) => { onChange(range); onClose() }
  const show = (date: string) => { setView(date); setLevel('month') }
  const yearButton = (direction: -1 | 1) => <ActionIcon type="button" variant="subtle" color="gray"
    aria-label={direction === -1 ? text('上一年', 'Previous year') : text('下一年', 'Next year')}
    disabled={direction === -1 ? view.startsWith('0001') : view.startsWith('9999')}
    onClick={() => show(dayjs(view).add(direction, 'year').format('YYYY-MM-DD'))}>
    <Icon path={direction === -1 ? mdiChevronDoubleLeft : mdiChevronDoubleRight} size={0.82} aria-hidden />
  </ActionIcon>
  const endpoint = (key: keyof DateRange, name: string) => {
    const change = (date: string) => {
      setDraft({ ...draft, [key]: date })
      if (validRangeDay(date, maxDate)) show(date)
    }
    return <TextInput aria-label={name} placeholder={name} value={draft[key]} maxLength={10} autoComplete="off"
      title="YYYY-MM-DD" onChange={event => change(event.currentTarget.value)}
      error={Boolean((draft[key] && !validRangeDay(draft[key], maxDate)) || (key === 'to' && reversed))}
      rightSection={draft[key] && <CloseButton size="sm" aria-label={text(`清除${name}`, `Clear ${name}`)} onClick={() => change('')} />} />
  }
  return <DraggableModal opened title={label} onClose={onClose} size="53rem" classNames={{ body: css.body }}>
    <form onSubmit={event => { event.preventDefault(); if (ready) commit(draft) }}>
      <div className={css.panel}>
        <div className={css.shortcuts} role="group" aria-label={text('快捷时间', 'Quick ranges')}>
          {shortcuts.map(([key, zh, en]) => {
            const range = ranges[key]
            return <UnstyledButton type="button" key={key} className={css.shortcut}
              aria-pressed={active === key}
              onClick={() => { setPreferred(key); setDraft(range); show(range.from) }}>{text(zh, en)}</UnstyledButton>
          })}
        </div>
        <div className={css.picker}>
          <div className={css.endpoints}>
            {endpoint('from', text('开始日期', 'Start date'))}
            <Icon path={mdiChevronRight} size={0.9} aria-hidden />
            {endpoint('to', text('结束日期', 'End date'))}
          </div>
          <div className={css.calendar}>
            <DatesProvider settings={{ locale, firstDayOfWeek: 1, consistentWeeks: true }}>
              <DatePicker type="range" allowSingleDateInRange numberOfColumns={2} columnsToScroll={1}
                date={view} onDateChange={setView} level={level} onLevelChange={setLevel}
                value={[from, to]} onChange={([start, end]) => setDraft({ from: start ?? '', to: end ?? '' })}
                minDate="0001-01-02" maxDate={maxDate} fullWidth withCellSpacing={false} weekendDays={[]}
                hideOutsideDates={false} getDayAriaLabel={date => date}
                getDayProps={date => ({ 'aria-current': date === today ? 'date' : undefined })}
                {...calendarHeaderProps(locale.startsWith('zh'))} {...(locale.startsWith('zh') && zhLabels)}
                classNames={{ day: calendar.cell, calendarHeader: css.header, monthsListControl: surfaces.periodCell,
                  yearsListControl: surfaces.periodCell, levelsGroup: css.months, weekday: css.weekday }} />
            </DatesProvider>
            {level === 'month' && <div className={css.years}>{yearButton(-1)}{yearButton(1)}</div>}
          </div>
        </div>
      </div>
      {(invalid || reversed) && <div role="alert" className={css.error}>{invalid
        ? text('请按 YYYY-MM-DD 输入有效日期。', 'Enter a valid date in YYYY-MM-DD format.')
        : text('结束日期不能早于开始日期。', 'End date cannot precede start date.')}</div>}
      <FormActions className={css.actions} onCancel={onClose} cancelLabel={text('取消', 'Cancel')}
        submitLabel={text('确定', 'Confirm')} submitDisabled={!ready} gap="xs"
        secondaryAction={<Button type="button" variant="subtle" onClick={() => commit({ from: '', to: '' })}>{text('清空', 'Clear')}</Button>} />
    </form>
  </DraggableModal>
}
