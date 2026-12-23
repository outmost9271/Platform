import { ActionIcon, Button, Group, Text, Tooltip } from '@mantine/core'
import { mdiAccountOutline, mdiCheckCircleOutline, mdiChevronLeft, mdiChevronRight, mdiPencilOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import dayjs from 'dayjs'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import controls from '@Shared/styles/SelectionControls.module.css'
import { AppSelect } from '@Shared/ui/AppSelect'
import { DateField } from '@Shared/ui/DateField'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { formatDateTime, toBusinessDate } from '@Shared/utils/businessDate'
import type { DailyView, Selection } from './report'
import type { useDailyReport } from './useDailyReport'

type State = ReturnType<typeof useDailyReport>

function ReportActions({ state, view }: { state: State; view: DailyView }) {
  const text = useBilingualText()
  const { draft, editing, saving, reading, dirty, failure, blocked, reload, edit } = state
  const { report, canEdit } = view
  const submitted = report?.submittedAt
  const deadline = submitted && dayjs(toBusinessDate(submitted)).add(1, 'day').format('YYYY-MM-DD')
  const status = draft ? failure ? text('草稿未保存', 'Draft not saved')
    : saving === 'draft' ? text('正在保存草稿…', 'Saving draft…')
    : dirty ? text('待保存', 'Unsaved')
    : report ? text('草稿已保存', 'Draft saved') : text('提交后所有人可见', 'Visible to everyone once submitted')
    : editing ? text(`可修改至 ${deadline}`, `Editable through ${deadline}`)
    : submitted ? text(`已提交 · ${formatDateTime(submitted)}`, `Submitted · ${formatDateTime(submitted)}`) : null
  return <>
    {status && <Group gap={6} wrap="nowrap" c="dimmed" role="status">
      {submitted && !editing && <Icon path={mdiCheckCircleOutline} size={0.8} aria-hidden />}
      <Text size="sm">{status}</Text>
    </Group>}
    {editing && <Button variant="default" h="var(--app-toolbar-field-size)" onClick={reload} disabled={!!saving || reading}>{text('取消', 'Cancel')}</Button>}
    {draft || editing ? <Button type="submit" form="daily-report-form" h="var(--app-toolbar-field-size)"
      disabled={blocked || reading || saving === 'draft'} loading={saving === 'submit'}>
      {editing ? text('保存修改', 'Save changes') : text('提交日报', 'Submit report')}
    </Button> : canEdit && <Tooltip label={text(`可修改至 ${deadline}`, `Editable through ${deadline}`)} events={{ hover: true, focus: true, touch: false }}>
      <Button h="var(--app-toolbar-field-size)" onClick={edit} disabled={reading} leftSection={<Icon path={mdiPencilOutline} size={0.8} aria-hidden />}>
        {text('编辑日报', 'Edit report')}
      </Button>
    </Tooltip>}
  </>
}

export function ReportToolbar({ view, state, select }: {
  view: DailyView; state: State; select: (next: Selection) => void
}) {
  const text = useBilingualText()
  const { date, today, userId, selfId, users } = view
  const disabled = state.reading || !!state.saving
  const days = new Map(view.days.map((day) => [day.date, day.submitted ? 'submitted' as const : 'draft' as const]))
  function step(delta: number) {
    const next = dayjs(date).add(delta, 'day').format('YYYY-MM-DD')
    const label = delta < 0 ? text('前一天', 'Previous day') : text('后一天', 'Next day')
    return <Tooltip label={label}>
      <ActionIcon variant="default" className={controls.toolbarIcon} aria-label={label}
        disabled={disabled || next > today || next < '0001-01-02'} onClick={() => select({ date: next, userId })}>
        <Icon path={delta < 0 ? mdiChevronLeft : mdiChevronRight} size={0.9} aria-hidden />
      </ActionIcon>
    </Tooltip>
  }
  return <WorkspaceToolbar actions={<ReportActions view={view} state={state} />}>
    <Group gap={6} wrap="nowrap">
      {step(-1)}
      <DateField appearance="toolbar" surface="square" aria-label={text('日报日期', 'Report date')}
        w={240} value={date} maxDate={today} minDate="0001-01-02" allowDeselect={false} disabled={disabled}
        valueFormat={text('YYYY年MM月DD日 dddd', 'MMM D, YYYY · ddd')} getDayAriaLabel={(day) => day}
        onChange={(day) => { if (day && day !== date) select({ date: day, userId }) }}
        getDayAppearance={(day) => ({ status: days.get(day) })}
        getDayProps={(day) => {
          const status = days.get(day)
          const label = status === 'submitted' ? text('已提交', 'Submitted') : status === 'draft' ? text('草稿', 'Draft') : undefined
          return { title: label, 'aria-description': label, 'aria-current': day === today ? 'date' : undefined }
        }} />
      {step(1)}
    </Group>
    <Button variant="default" h="var(--app-toolbar-field-size)" disabled={disabled || date === today}
      onClick={() => select({ date: today, userId })}>{text('今天', 'Today')}</Button>
    <AppSelect appearance="toolbar" w={196} aria-label={text('查看日报', 'View reports by')} searchable allowDeselect={false}
      value={userId} disabled={disabled} leftSection={<Icon path={mdiAccountOutline} size={0.8} aria-hidden />}
      data={users.map(({ id, name }) => ({ value: id, label: id === selfId ? text('我的日报', 'My reports') : name }))}
      nothingFoundMessage={text('未找到填报人', 'No authors found')}
      onChange={(id) => { if (id && id !== userId) select({ date, userId: id }) }} />
    <RefreshButton label={text('刷新日报', 'Refresh report')} onClick={state.reload} disabled={!!state.saving} loading={state.reading} />
  </WorkspaceToolbar>
}
