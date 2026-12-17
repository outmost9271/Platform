import { Alert, Badge, Button, Group, SegmentedControl, Stack, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiArrowRight, mdiCalendarMonthOutline, mdiCalendarWeekOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { formatMoney } from '@Shared/utils/currency'
import { getApiErrorMessage, isConflictError, isResourceUnavailable } from '@Shared/api/httpError'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { FormActions } from '@Shared/ui/FormActions'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RecordList } from '@Shared/ui/RecordList'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { useListReturn } from '@App/navigation/useListReturn'
import { loadModule } from '@Shared/api/moduleApi'
import { readPhase } from '@Shared/utils/readPhase'
import { PeriodTools } from './PeriodTools'
import { createEntry, entriesUrl, planUrl } from '../api/marketingPlansApi'
import { needsInput, periodFor, type Period, type PlanEntry, type PlanKind, type PlanListResponse } from '../model/plans'
import { entryPath, planListPath } from '../public/planLinks'
import classes from '../Plans.module.css'

const pageSize = 20
type Filter = 'all' | PlanKind
const filtered = (items: PlanEntry[], filter: Filter) => filter === 'all' ? items : items.filter((item) => item.kind === filter)

function NewEntry({ initial, data, close, show, refresh }: {
  initial: Period; data: PlanListResponse; close: () => void; show: (entry: PlanEntry, created: boolean) => void; refresh: () => void
}) {
  const text = useBilingualText()
  const [date, setDate] = useState(initial.start)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const { commit } = useWorkspaceGuard(false, busy)
  const period = periodFor(initial.kind, date)
  const existing = data.items.find((entry) => entry.kind === period.kind && entry.start === period.start)
  const title = period.kind === 'week' ? text('新建周计划', 'New weekly plan') : text('新建月计划', 'New monthly plan')

  async function submit() {
    if (locked.current) return
    if (existing) return show(existing, false)
    locked.current = true
    setBusy(true)
    setError('')
    try {
      const entry = await createEntry(period, data.requestToken)
      commit(() => show(entry, true))
    } catch (reason) {
      if (isConflictError(reason) || isResourceUnavailable(reason)) refresh()
      setError(getApiErrorMessage(reason, text('未能确认创建结果，请刷新列表核对。', 'Could not confirm creation. Refresh the list to check.')))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  return <DraggableModal opened title={title} size="md" busy={busy} onClose={close} returnFocus={false}
    withCloseButton={!busy} closeOnEscape={!busy && !pickerOpen} closeOnClickOutside={!busy && !pickerOpen}>
    <Stack gap="sm">
      <PeriodTools kind={period.kind} date={date} today={getBusinessToday()} onPickerChange={setPickerOpen}
        change={(next) => { setPickerOpen(false); setError(''); setDate(next) }} />
      {existing && <Text size="sm" c="dimmed" role="status">{text('该周期已有计划', 'A plan already exists for this period')}</Text>}
      {error && !existing && <Alert color="red" role="alert">{error}</Alert>}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={close}
        submitLabel={existing ? text('定位已有计划', 'Locate existing plan') : text('创建', 'Create')} saving={busy} onSubmitClick={submit} />
    </Stack>
  </DraggableModal>
}

export function PlanList({ userId, canUseChannels, prefill }: {
  userId: string; canUseChannels: boolean; prefill?: Period
}) {
  const text = useBilingualText()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { mutate } = useSWRConfig()
  const { initial, page, setPage, detailLink, onPageLoaded } = useListReturn<Filter>('all', pageSize)
  const [filter, setFilter] = useState(initial)
  const [creating, setCreating] = useState(prefill)
  const trigger = useRef<HTMLButtonElement>(null)
  const [highlight, setHighlight] = useState<string>()
  const highlighted = useRef<HTMLAnchorElement>(null)
  const request = useSWR<PlanListResponse>([entriesUrl, userId], () => loadModule(entriesUrl), {
    keepPreviousData: false, dedupingInterval: 0, shouldRetryOnError: false,
    onSuccess: (data) => onPageLoaded({ total: filtered(data.items, filter).length }),
  })
  const data = isResourceUnavailable(request.error) ? undefined : request.data
  const items = data && filtered(data.items, filter)
  const phase = readPhase({ hasData: Boolean(data), empty: items?.length === 0, error: request.error, validating: request.isValidating })
  const refresh = () => void request.mutate()
  const today = getBusinessToday()
  useEffect(() => {
    if (!highlight) return
    highlighted.current?.focus({ preventScroll: true })
    highlighted.current?.scrollIntoView({ block: 'nearest' })
  }, [highlight])

  function close() {
    setCreating(undefined)
    if (prefill) void navigate(planListPath(pathname), { replace: true })
  }
  function cancel() {
    const button = trigger.current
    close()
    requestAnimationFrame(() => button?.focus({ preventScroll: true }))
  }
  function show(entry: PlanEntry, created: boolean) {
    if (!data) return
    let next = data.items
    if (created) {
      // Match the server order so adding a past period can reveal a row on a later page.
      next = [entry, ...next.filter(({ id }) => id !== entry.id)].sort((a, b) => b.start.localeCompare(a.start) || b.kind.localeCompare(a.kind))
      void request.mutate({ ...data, items: next })
      void mutate([planUrl(entry), userId, canUseChannels], undefined, { revalidate: false })
      notifications.show({ color: 'teal', message: text('计划已创建，点击条目填写。', 'Plan created. Select its row to fill it in.') })
    }
    const scope = filter === 'all' ? filter : entry.kind
    setFilter(scope)
    setPage(1 + Math.floor(filtered(next, scope).findIndex(({ id }) => id === entry.id) / pageSize))
    setHighlight(entry.id)
    close()
  }
  return <Stack gap="md" miw={0} className={classes.list}>
    <WorkspaceToolbar actions={(['week', 'month'] as const).map((kind) => (
      <Button key={kind} h="var(--app-toolbar-field-size)" variant={kind === 'week' ? 'filled' : 'light'} disabled={!data}
        aria-haspopup="dialog" ref={creating?.kind === kind ? trigger : undefined}
        leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />} onClick={() => { setHighlight(undefined); setCreating(periodFor(kind, today)) }}>
        {kind === 'week' ? text('新建周计划', 'New weekly plan') : text('新建月计划', 'New monthly plan')}
      </Button>
    ))}>
      <SegmentedControl h="var(--app-toolbar-field-size)" aria-label={text('计划类型', 'Plan type')} value={filter}
        data={[{ value: 'all', label: text('全部', 'All') }, { value: 'week', label: text('周计划', 'Weekly') }, { value: 'month', label: text('月计划', 'Monthly') }]}
        onChange={(value) => { setFilter(value as Filter); setPage(1); setHighlight(undefined) }} />
      <RefreshButton label={text('刷新计划列表', 'Refresh plans')} loading={request.isValidating} onClick={refresh} />
    </WorkspaceToolbar>
    {creating && data && <NewEntry initial={creating} data={data} close={cancel} show={show} refresh={refresh} />}
    {request.error && <ReadError error={request.error} retry={refresh} loading={request.isValidating} />}
    {phase === 'pending' && <WorkspacePending />}
    {items?.length === 0 && <Empty appearance="panel" mdiPath={mdiCalendarMonthOutline} iconSize={2}
      title={filter === 'all' ? text('还没有计划', 'No plans yet') : filter === 'week' ? text('暂无周计划', 'No weekly plans') : text('暂无月计划', 'No monthly plans')}
      description={text('先新建周计划或月计划，再点击计划填写内容。', 'Create a weekly or monthly plan, then select it to fill in the details.')} />}
    {items && items.length > 0 && <>
      <div>
        <div className={`${classes.entry} ${classes.columns}`} aria-hidden="true">
          <span>{text('计划类型', 'Type')}</span><span>{text('计划周期', 'Period')}</span>
          <span>{text('目标商机数', 'Target count')}</span><span>{text('目标商机金额', 'Target amount')}</span><span>{text('填写状态', 'Status')}</span>
        </div>
        <RecordList variant="clickable" aria-label={text('计划列表', 'Plans')}>
          {items.slice((page - 1) * pageSize, page * pageSize).map((entry) => {
            const weekly = entry.kind === 'week'
            const pending = needsInput(entry)
            const selected = highlight === entry.id
            return <li key={entry.id}>
              <Link to={entryPath(pathname, entry)} {...detailLink(filter)} ref={selected ? highlighted : undefined}
                className={`${classes.entry} ${classes.row}`} data-highlight={selected || undefined}>
                <Group gap="xs" wrap="nowrap" data-record-title>
                  <Icon path={weekly ? mdiCalendarWeekOutline : mdiCalendarMonthOutline} size={0.85} aria-hidden="true" />
                  {weekly ? text('周计划', 'Weekly') : text('月计划', 'Monthly')}
                </Group>
                <Group gap="xs">{entry.start} – {entry.end}
                  {entry.start <= today && today <= entry.end && <Badge variant="light">{weekly ? text('本周', 'This week') : text('本月', 'This month')}</Badge>}
                </Group>
                <span data-label={text('目标商机数', 'Target count')}>{pending ? '—' : entry.opportunityCount}</span>
                <span data-label={text('目标商机金额', 'Target amount')}>{pending ? '—' : formatMoney(entry.opportunityAmount)}</span>
                <Badge variant="light" color={pending ? 'orange' : 'teal'}>{pending ? text('待填写', 'Not filled in') : text('已填写', 'Filled in')}</Badge>
                <Icon path={mdiArrowRight} size={0.8} aria-hidden="true" />
              </Link>
            </li>
          })}
        </RecordList>
      </div>
      <ListFooter total={items.length} page={page} pageSize={pageSize} onPageChange={(next) => { setPage(next); setHighlight(undefined); window.scrollTo(0, 0) }}>
        {text(`共 ${items.length} 份计划`, `${items.length} plans`)}
      </ListFooter>
    </>}
  </Stack>
}
