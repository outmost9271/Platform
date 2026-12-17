import { Alert, Button, Checkbox, Group, ScrollArea, SegmentedControl, Stack, Text } from '@mantine/core'
import { mdiAccountGroupOutline, mdiArrowRight, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { AppSelect } from '@Shared/ui/AppSelect'
import { FormActions } from '@Shared/ui/FormActions'
import { RecordList, RecordListItem } from '@Shared/ui/RecordList'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { SearchInput } from '@Shared/ui/SearchInput'
import { readPhase } from '@Shared/utils/readPhase'
import { BoardResults } from './BoardResults'
import { PeriodTools } from './PeriodTools'
import { boardQuery, boardUrl } from '../api/marketingPlansApi'
import { summarize, type BoardPerson, type BoardResponse, type BoardScope, type BoardView } from '../model/board'
import { isPlanKind, periodFor, planKinds, type PlanKind } from '../model/plans'
import { entryPath, validDate } from '../public/planLinks'
import { useBoardRead } from '../hooks/useBoardRead'

const toolbarSegments = { label: { paddingInline: 6 } }

function PeoplePicker({ people, selected, close, confirm }: {
  people: BoardPerson[]; selected: string[]; close: () => void; confirm: (ids: string[]) => void
}) {
  const text = useBilingualText()
  const [draft, setDraft] = useState(selected)
  const [query, setQuery] = useState('')
  const match = query.trim().toLowerCase()
  const results = people.filter((p) => `${p.name} ${p.groupName ?? ''}`.toLowerCase().includes(match))
  const valid = people.filter((p) => draft.includes(p.id)).map((p) => p.id)
  const title = text('选择成员', 'Select members')
  return <DraggableModal opened title={title} size="md" onClose={close} returnFocus={false}>
    <Stack gap="sm">
      <SearchInput appearance="form" data-autofocus value={query} placeholder={text('搜索姓名、用户名或用户组', 'Search name, username or group')}
        onChange={(event) => setQuery(event.currentTarget.value)} data-mantine-stop-propagation={query ? 'true' : undefined}
        onKeyDown={(event) => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) setQuery('') }} />
      <Group justify="space-between">
        <Text size="sm" role="status">{text(`已选 ${valid.length} / 100 人`, `Selected: ${valid.length} / 100`)}</Text>
        <Button size="compact-sm" variant="subtle" onClick={() => setDraft([])} disabled={!valid.length}>{text('清空', 'Clear')}</Button>
      </Group>
      {!results.length ? <Empty appearance="compact" title={text('没有符合条件的成员', 'No matching members')} />
        : <ScrollArea.Autosize mah="min(42dvh, 400px)" scrollbarSize={5} offsetScrollbars="y">
          <RecordList aria-label={title}>
            {results.map((person) => {
              const checked = draft.includes(person.id)
              return <RecordListItem key={person.id}>
                <Checkbox label={person.name} description={person.groupName || text('未分配用户组', 'Unassigned')}
                  styles={{ label: { overflowWrap: 'anywhere' }, description: { overflowWrap: 'anywhere' } }}
                  checked={checked} disabled={!checked && valid.length >= 100}
                  onChange={() => setDraft(checked ? draft.filter((id) => id !== person.id) : [...draft, person.id])} />
              </RecordListItem>
            })}
          </RecordList>
        </ScrollArea.Autosize>}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={close} submitLabel={text('确定', 'Confirm')}
        submitDisabled={!valid.length} onSubmitClick={() => confirm(valid)} />
    </Stack>
  </DraggableModal>
}

export function PlanBoard({ userId, canUseChannels }: { userId: string; canUseChannels: boolean }) {
  const text = useBilingualText()
  const [params, setParams] = useSearchParams()
  const today = getBusinessToday()
  const requested = params.get('kind')
  const kind = isPlanKind(requested) ? requested : 'week'
  const labels = {
    year: { board: text('年看板', 'Yearly'), create: text('新建年计划', 'New yearly plan') },
    quarter: { board: text('季看板', 'Quarterly'), create: text('新建季计划', 'New quarterly plan') },
    month: { board: text('月看板', 'Monthly'), create: text('新建月计划', 'New monthly plan') },
    week: { board: text('周看板', 'Weekly'), create: text('新建周计划', 'New weekly plan') },
  }
  const anchor = params.get('date')
  const date = validDate(anchor) ? anchor : today
  const period = periodFor(kind, date)
  const [view, setView] = useState<BoardView>('personal')
  const [group, setGroup] = useState<string>()
  const [ids, setIds] = useState<string[]>([])
  const [mode, setMode] = useState('values')
  const [picking, setPicking] = useState(false)
  const trigger = useRef<HTMLElement | null>(null)
  const choose = useRef<HTMLButtonElement>(null)
  const scopeRequest = useBoardRead<BoardScope>(`${boardUrl}/scope`, userId, canUseChannels)
  const scope = scopeRequest.data
  const groupId = group ?? scope?.groups[0]?.id ?? ''
  const url = boardQuery(period, view, scope, groupId, ids)
  const request = useBoardRead<BoardResponse>(url, userId, canUseChannels, () => void scopeRequest.mutate())
  const data = isResourceUnavailable(scopeRequest.error) ? undefined : request.data
  const phase = readPhase({ enabled: !!url, hasData: Boolean(data), empty: !data?.items.length,
    error: request.error || scopeRequest.error, validating: request.isValidating })
  const refresh = () => { void scopeRequest.mutate(); void request.mutate() }
  function changePeriod(nextKind: PlanKind, nextDate: string) {
    setParams({ kind: nextKind, date: nextDate }, { replace: true })
  }
  function openPicker() {
    trigger.current = document.activeElement as HTMLElement
    setPicking(true)
  }
  function closePicker() {
    setPicking(false)
    requestAnimationFrame(() => (choose.current ?? trigger.current)?.focus({ preventScroll: true }))
  }
  const selected = scope?.people.filter((person) => ids.includes(person.id)) ?? []
  const summary = data && summarize(data.items, data.canUseChannels)
  const missing = data?.items[0]?.status === 'missing'
  const action = view === 'personal' && data && data.items.length > 0 && (
    <Button component={Link} variant={missing ? 'filled' : 'light'} h="var(--app-toolbar-field-size)" to={entryPath('/marketing', data, missing)}
      leftSection={missing && <Icon path={mdiPlus} size={0.85} aria-hidden="true" />}
      rightSection={!missing && <Icon path={mdiArrowRight} size={0.85} aria-hidden="true" />}>
      {missing ? labels[data.kind].create : !summary?.totals ? text('填写计划', 'Fill in plan') : text('查看计划', 'View plan')}
    </Button>
  )
  return <Stack gap="md" miw={0}>
    <WorkspaceToolbar gap={8} actions={action}>
      <SegmentedControl<PlanKind> h="var(--app-toolbar-field-size)" styles={toolbarSegments} value={kind} aria-label={text('看板周期', 'Period')}
        data={planKinds.map((value) => ({ value, label: labels[value].board }))}
        onChange={(value) => changePeriod(value, today >= period.start && today <= period.end ? today : date)} />
      <PeriodTools kind={kind} date={date} today={today} toolbar change={(next) => changePeriod(kind, next)} />
      <SegmentedControl h="var(--app-toolbar-field-size)" styles={toolbarSegments} value={view} aria-label={text('看板视角', 'Perspective')} data={[
        { value: 'personal', label: text('个人视角', 'Personal') },
        { value: 'team', label: text('组长视角', 'Team'), disabled: !scope?.groups.length },
        { value: 'custom', label: text('自定义视角', 'Custom'), disabled: !scope?.people.length },
      ]} onChange={(value) => {
        if (value === 'custom') openPicker()
        else if (value === 'team') { setGroup(groupId); setView('team') }
        else setView('personal')
      }} />
      <RefreshButton label={text('刷新计划看板', 'Refresh board')} onClick={refresh} loading={scopeRequest.isValidating || request.isValidating} />
    </WorkspaceToolbar>
    {view !== 'personal' && scope && <WorkspaceToolbar>
      {view === 'team' ? <>
        <Text size="sm" fw={500}>{text('用户组', 'Group')}</Text>
        <AppSelect appearance="toolbar" w={280} aria-label={text('查看用户组', 'Select group')}
          data={scope.groups.map((g) => ({ value: g.id, label: g.name }))} value={url ? groupId : null}
          allowDeselect={false} placeholder={text('请选择用户组', 'Choose a group')} onChange={(id) => { if (id) setGroup(id) }} />
      </> : <>
        <Button ref={choose} h="var(--app-toolbar-field-size)" variant="light" aria-haspopup="dialog"
          leftSection={<Icon path={mdiAccountGroupOutline} size={0.85} aria-hidden="true" />} onClick={openPicker}>
          {text('选择成员', 'Select members')}
        </Button>
        <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{selected.slice(0, 3).map((person) => person.name).join(text('、', ', '))}
          {selected.length > 3 && text(` 等 ${selected.length} 人`, ` and ${selected.length - 3} others`)}</Text>
      </>}
      {data && summary && data.items.length > 0 && <Group gap="lg" fz="sm" ms="auto">
        <span>{text(`已填写 ${summary.statuses.filled} / ${data.items.length} 人`, `Filled in: ${summary.statuses.filled} / ${data.items.length}`)}</span>
        {(kind === 'week' || summary.statuses.pending > 0) && <span>{text(`待填写 ${summary.statuses.pending} 人`, `Pending: ${summary.statuses.pending}`)}</span>}
        <span>{text(`未创建 ${summary.statuses.missing} 人`, `Not created: ${summary.statuses.missing}`)}</span>
      </Group>}
    </WorkspaceToolbar>}
    {picking && scope && <PeoplePicker people={scope.people} selected={ids} close={closePicker}
      confirm={(next) => { setIds(next); setView('custom'); closePicker() }} />}
    {(request.error || scopeRequest.error) && <ReadError error={request.error || scopeRequest.error} retry={refresh} loading={request.isValidating} />}
    {!url && scope && <Alert color="orange">{text('可查看的人员范围已变化，请重新选择。', 'Access changed. Please select a scope again.')}</Alert>}
    {phase === 'pending' && <WorkspacePending />}
    {data && summary && <BoardResults key={url} data={data} view={view} userId={userId} onDenied={refresh}
      group={view === 'team' ? scope?.groups.find((item) => item.id === groupId) : undefined}
      totals={summary.totals} mode={mode} setMode={setMode} />}
  </Stack>
}
