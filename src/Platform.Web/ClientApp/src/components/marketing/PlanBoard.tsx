import { Alert, Button, Checkbox, Group, ScrollArea, SegmentedControl, Stack, Text } from '@mantine/core'
import { mdiAccountGroupOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import useSWR from 'swr'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { MarketPending, ReadError, useMarketText } from '@Components/projects/market'
import { getBusinessToday, isProjectUnavailable } from '@Components/projects/projectApi'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { SearchInput } from '@Components/ui/SearchInput'
import { loadModule } from '@Utils/ModuleApi'
import { readPhase } from '@Utils/readPhase'
import { BoardResults } from './BoardResults'
import { PeriodTools } from './PeriodTools'
import { boardQuery, boardUrl, summarize, type BoardPerson, type BoardResponse, type BoardScope, type BoardView } from './board'
import { periodFor, validDate, type PlanKind } from './plans'

// On a fresh visit or scope change, wait for the server to confirm access before showing any cached names or totals.
function useBoardRead<T>(url: string | null, userId: string, canUseChannels: boolean, denied?: () => void) {
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const request = useSWR<T>(url ? [url, userId, canUseChannels] : null, ([path]: [string, string, boolean]) => loadModule<T>(path), {
    dedupingInterval: 0, keepPreviousData: false, shouldRetryOnError: false, revalidateOnMount: true,
    onSuccess: () => setConfirmed(url),
    onError: (error) => {
      if (isProjectUnavailable(error)) {
        setConfirmed(null)
        denied?.()
      }
    },
  })
  const data = url && confirmed === url && !isProjectUnavailable(request.error) ? request.data : undefined
  return { data, error: request.error, isValidating: request.isValidating, mutate: request.mutate }
}

function PeoplePicker({ people, selected, close, confirm }: {
  people: BoardPerson[]; selected: string[]; close: () => void; confirm: (ids: string[]) => void
}) {
  const text = useMarketText()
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
  const text = useMarketText()
  const [params, setParams] = useSearchParams()
  const today = getBusinessToday()
  const kind = params.get('kind') === 'month' ? 'month' : 'week'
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
  const data = isProjectUnavailable(scopeRequest.error) ? undefined : request.data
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
  return <Stack gap="lg" miw={0}>
    <Group justify="space-between" gap="sm">
      <Group gap="sm">
        <SegmentedControl h={40} value={kind} aria-label={text('看板周期', 'Period')}
          data={[{ value: 'week', label: text('周看板', 'Weekly') }, { value: 'month', label: text('月看板', 'Monthly') }]}
          onChange={(value) => changePeriod(value === 'month' ? 'month' : 'week', today >= period.start && today <= period.end ? today : date)} />
        <PeriodTools kind={kind} date={date} today={today} toolbar change={(next) => changePeriod(kind, next)} />
        <RefreshButton label={text('刷新计划看板', 'Refresh board')} onClick={refresh} loading={scopeRequest.isValidating || request.isValidating} />
      </Group>
      <SegmentedControl h={40} value={view} aria-label={text('看板视角', 'Perspective')} data={[
        { value: 'personal', label: text('个人视角', 'Personal') },
        { value: 'team', label: text('组长视角', 'Team'), disabled: !scope?.groups.length },
        { value: 'custom', label: text('自定义视角', 'Custom'), disabled: !scope?.people.length },
      ]} onChange={(value) => {
        if (value === 'custom') openPicker()
        else if (value === 'team') { setGroup(groupId); setView('team') }
        else setView('personal')
      }} />
    </Group>
    {view !== 'personal' && scope && <Group justify="space-between" gap="sm">
      {view === 'team' ? <Group gap="sm">
        <Text size="sm" fw={500}>{text('用户组', 'Group')}</Text>
        <AppSelect appearance="toolbar" w={280} aria-label={text('查看用户组', 'Select group')}
          data={scope.groups.map((g) => ({ value: g.id, label: g.name }))} value={url ? groupId : null}
          allowDeselect={false} placeholder={text('请选择用户组', 'Choose a group')} onChange={(id) => { if (id) setGroup(id) }} />
      </Group> : <Group gap="sm">
        <Button ref={choose} h={40} variant="light" aria-haspopup="dialog" leftSection={<Icon path={mdiAccountGroupOutline} size={0.85} aria-hidden="true" />} onClick={openPicker}>
          {text('选择成员', 'Select members')}
        </Button>
        <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{selected.slice(0, 3).map((person) => person.name).join(text('、', ', '))}
          {selected.length > 3 && text(` 等 ${selected.length} 人`, ` and ${selected.length - 3} others`)}</Text>
      </Group>}
      {data && summary && data.items.length > 0 && <Group gap="lg" fz="sm">
        <span>{text(`已填写 ${summary.statuses.filled} / ${data.items.length} 人`, `Filled in: ${summary.statuses.filled} / ${data.items.length}`)}</span>
        <span>{text(`待填写 ${summary.statuses.pending} 人`, `Pending: ${summary.statuses.pending}`)}</span>
        <span>{text(`未创建 ${summary.statuses.missing} 人`, `Not created: ${summary.statuses.missing}`)}</span>
      </Group>}
    </Group>}
    {picking && scope && <PeoplePicker people={scope.people} selected={ids} close={closePicker}
      confirm={(next) => { setIds(next); setView('custom'); closePicker() }} />}
    {(request.error || scopeRequest.error) && <ReadError error={request.error || scopeRequest.error} retry={refresh} loading={request.isValidating} />}
    {!url && scope && <Alert color="orange">{text('可查看的人员范围已变化，请重新选择。', 'Access changed. Please select a scope again.')}</Alert>}
    {phase === 'pending' && <MarketPending />}
    {data && summary && <BoardResults key={url} data={data} personal={view === 'personal'} totals={summary.totals} mode={mode} setMode={setMode} />}
  </Stack>
}
