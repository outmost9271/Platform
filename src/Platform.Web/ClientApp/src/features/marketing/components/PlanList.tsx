import { Badge, Button, Group, SegmentedControl, Stack } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiCalendarMonthOutline, mdiCalendarWeekOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { Empty } from '@Shared/ui/Empty'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { formatMoney } from '@Shared/utils/currency'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RecordList } from '@Shared/ui/RecordList'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { useListReturn } from '@App/navigation/useListReturn'
import { loadModule } from '@Shared/api/moduleApi'
import { readPhase } from '@Shared/utils/readPhase'
import { NewEntry } from './NewEntry'
import { entriesUrl, planUrl } from '../api/marketingPlansApi'
import { usePlanLabels } from '../hooks/usePlanLabels'
import {
  needsInput, percentageOf, periodFor, planHierarchy, planKinds, type Period, type PlanEntry, type PlanKind, type PlanListResponse,
} from '../model/plans'
import { entryPath, planListPath } from '../public/planLinks'
import classes from '../Plans.module.css'

const pageSize = 20
type Filter = 'all' | PlanKind
const filtered = (items: PlanEntry[], filter: Filter) => filter === 'all' ? items : items.filter((item) => item.kind === filter)

export function PlanList({ userId, canUseChannels, prefill }: {
  userId: string; canUseChannels: boolean; prefill?: Period
}) {
  const text = useBilingualText()
  const { names, current, periodLabel, action } = usePlanLabels()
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
  const primary = filter === 'all' ? planHierarchy(periodFor('week', today), data?.items ?? []).missing?.kind ?? 'week' : filter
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
      notifications.show({ color: 'teal', message: needsInput(entry) ? text('计划已创建，点击条目填写。', 'Plan created. Select its row to fill it in.')
        : text('计划已创建', 'Plan created') })
    }
    const scope = filter === 'all' ? filter : entry.kind
    setFilter(scope)
    setPage(1 + Math.floor(filtered(next, scope).findIndex(({ id }) => id === entry.id) / pageSize))
    setHighlight(entry.id)
    close()
  }
  return <Stack gap="md" miw={0} className={classes.list}>
    <WorkspaceToolbar actions={planKinds.map((kind) => (
      <Button key={kind} h="var(--app-toolbar-field-size)" variant={kind === primary ? 'filled' : 'light'} disabled={!data}
        aria-haspopup="dialog" ref={creating?.kind === kind ? trigger : undefined}
        leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />} onClick={() => { setHighlight(undefined); setCreating(periodFor(kind, today)) }}>
        {action(kind, '新建', 'New')}
      </Button>
    ))}>
      <SegmentedControl h="var(--app-toolbar-field-size)" aria-label={text('计划类型', 'Plan type')} value={filter}
        data={[{ value: 'all', label: text('全部', 'All') }, ...planKinds.map((value) => ({ value, label: names[value] }))]}
        onChange={(value) => { setFilter(value as Filter); setPage(1); setHighlight(undefined) }} />
      <RefreshButton label={text('刷新计划列表', 'Refresh plans')} loading={request.isValidating} onClick={refresh} />
    </WorkspaceToolbar>
    {creating && data && <NewEntry initial={creating} data={data} close={cancel} show={show} refresh={refresh} />}
    {request.error && <ReadError error={request.error} retry={refresh} loading={request.isValidating} />}
    {phase === 'pending' && <WorkspacePending />}
    {items?.length === 0 && <Empty appearance="panel" mdiPath={mdiCalendarMonthOutline} iconSize={2}
      title={filter === 'all' ? text('还没有计划', 'No plans yet') : text(`暂无${names[filter]}`, `No ${names[filter].toLowerCase()}s`)}
      description={text('先设定年计划的商机金额，再依次创建季度、月和周计划。', 'Set an annual opportunity goal, then create quarterly, monthly and weekly plans in order.')} />}
    {data && items && items.length > 0 && <>
      <div>
        <div className={`${classes.entry} ${classes.columns}`} aria-hidden="true">
          <span>{text('计划类型', 'Type')}</span><span>{text('计划周期', 'Period')}</span>
          <span>{text('商机目标', 'Opportunity goal')}</span><span>{text('占上级目标', 'Parent share')}</span><span>{text('填写状态', 'Status')}</span>
        </div>
        <RecordList variant="clickable" aria-label={text('计划列表', 'Plans')}>
          {items.slice((page - 1) * pageSize, page * pageSize).map((entry) => {
            const weekly = entry.kind === 'week'
            const pending = needsInput(entry)
            const selected = highlight === entry.id
            const share = pending ? '' : percentageOf(String(entry.opportunityAmount), planHierarchy(entry, data.items).parentAmount)
            return <li key={entry.id}>
              <Link to={entryPath(pathname, entry)} {...detailLink(filter)} ref={selected ? highlighted : undefined}
                className={`${classes.entry} ${classes.row}`} data-highlight={selected || undefined}>
                <Group gap="xs" wrap="nowrap" data-record-title>
                  <Icon path={weekly ? mdiCalendarWeekOutline : mdiCalendarMonthOutline} size={0.85} aria-hidden="true" />
                  {names[entry.kind]}
                </Group>
                <Group gap="xs">{periodLabel(entry)}
                  {entry.start <= today && today <= entry.end && <Badge variant="light">{current[entry.kind]}</Badge>}
                </Group>
                <span data-label={text('商机目标', 'Opportunity goal')}>{pending ? '—' : formatMoney(entry.opportunityAmount)}
                  {weekly && !pending && text(` · ${entry.opportunityCount} 个`, ` · ${entry.opportunityCount} deals`)}</span>
                <span data-label={text('占上级目标', 'Parent share')}>{share ? `${share}%` : '—'}</span>
                <Badge variant="light" color={pending ? 'orange' : 'teal'}>{pending ? text('待填写', 'Not filled in') : text('已填写', 'Filled in')}</Badge>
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
