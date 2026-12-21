import { Button, Group, SegmentedControl, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiCalendarMonthOutline, mdiCalendarTodayOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { useListReturn } from '@App/navigation/useListReturn'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { Empty } from '@Shared/ui/Empty'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { readPhase } from '@Shared/utils/readPhase'
import { entriesUrl, planUrl } from '../api/marketingPlansApi'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { isPlanKind, needsInput, periodFor, shiftDate, type Period, type PlanEntry, type PlanListResponse } from '../model/plans'
import { planCounts, planFilters, type PlanFilter } from '../model/planStatus'
import { buildPlanTree, calendarScope, currentPlan, periodKey, planGroups } from '../model/planTree'
import { planListPath, validDate } from '../public/planLinks'
import { NewEntry } from './NewEntry'
import { PlanCalendar } from './PlanCalendar'
import { PlanLedger, PlanScope } from './PlanLedger'
import classes from '../PlanCalendar.module.css'

type Position = { scope?: string; focus?: string }
type Creation = { initial: Period; parent?: Period }
const filterPath = (filter: PlanFilter) => filter === 'all' ? planListPath : `${planListPath}&status=${filter}`

export function PlanList({ userId, prefill }: { userId: string; prefill?: Period }) {
  const text = useBilingualText()
  const { names } = usePlanLabels()
  const { state, search } = useLocation()
  const navigate = useNavigate()
  const { mutate } = useSWRConfig()
  const today = getBusinessToday()
  const from = state?.locatePlan
  const locate = isPlanKind(from?.kind) && validDate(from?.date) ? periodKey(periodFor(from.kind, from.date)) : undefined
  const { initial, detailLink, onPageLoaded } = useListReturn<Position & { filter: PlanFilter }>({
    scope: locate, focus: locate, filter: 'all',
  }, Infinity)
  const [position, setPosition] = useState<Position>(initial)
  const [creating, setCreating] = useState<Creation | undefined>(() => prefill && { initial: prefill })
  const trigger = useRef<HTMLButtonElement | null>(null)
  const target = useRef<HTMLAnchorElement>(null)
  const requested = new URLSearchParams(search).get('status')
  const restored = state?.listKey && requested === null ? initial.filter : 'all'
  const filter = planFilters.find((value) => value === requested) ?? restored
  useEffect(() => {
    if (restored !== 'all') void navigate(filterPath(restored), { replace: true, state })
  }, [navigate, restored, state])
  const request = useSWR<PlanListResponse>([entriesUrl, userId], () => loadModule(entriesUrl), {
    keepPreviousData: false, dedupingInterval: 0, shouldRetryOnError: false,
    onSuccess: (response) => onPageLoaded({ total: response.items.length }),
  })
  const data = isResourceUnavailable(request.error) ? undefined : request.data
  const items = data?.items
  const tree = useMemo(() => buildPlanTree(items ?? []), [items])
  const counts = items && planCounts(items, today)
  const phase = readPhase({ hasData: Boolean(data), empty: items?.length === 0, error: request.error, validating: request.isValidating })
  const refresh = () => void request.mutate()
  const ready = Boolean(position.focus && tree?.nodes.has(position.focus))
  useEffect(() => {
    if (!ready || !target.current) return
    target.current.focus({ preventScroll: true })
    const anchor = target.current.closest('tr') ?? target.current
    anchor.scrollIntoView({ block: 'nearest' })
  }, [ready, position])
  if (!tree) return <ReadError error={new Error('Invalid plan hierarchy')} retry={refresh} loading={request.isValidating} />
  const current = currentPlan(tree.nodes, today)
  const selected = tree.nodes.get(position.scope ?? '') ?? current ?? tree.roots[0]
  const scope = selected && calendarScope(selected)
  const link = (key: string) => ({
    ...detailLink({ scope: scope?.key, focus: key, filter }),
    ref: key === position.focus ? target : undefined,
  })
  function changeFilter(next: PlanFilter) {
    setPosition({ scope: scope?.key })
    void navigate(filterPath(next), { replace: true })
  }
  function focusPlan(key: string) {
    if (prefill || filter !== 'all') void navigate(planListPath, { replace: true })
    setPosition({ scope: key, focus: key })
  }
  function create(creation: Creation, button: HTMLButtonElement) {
    trigger.current = button
    setCreating(creation)
  }
  function cancel() {
    setCreating(undefined)
    if (prefill) void navigate(planListPath, { replace: true })
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  function show(entry: PlanEntry, created: boolean) {
    if (!data) return
    if (created) {
      const next = [entry, ...data.items.filter(({ id }) => id !== entry.id)]
      void request.mutate({ ...data, items: next })
      void mutate([planUrl(entry), userId], undefined, { revalidate: false })
      notifications.show({ color: 'teal', message: needsInput(entry) && today <= entry.end
        ? text('计划已创建，点击条目填写。', 'Plan created. Select its row to fill it in.')
        : text('计划已创建', 'Plan created') })
    }
    setCreating(undefined)
    focusPlan(periodKey(entry))
  }

  const labels = {
    all: text('全部', 'All'), due: text('待完结（含逾期）', 'Due (incl. overdue)'),
    overdue: text('逾期', 'Overdue'), closed: text('已完结', 'Closed'),
  }
  const height = 'var(--app-toolbar-field-size)'
  const year = periodFor('year', today)
  const newYear = tree.nodes.has(periodKey(year)) ? periodFor('year', shiftDate('year', today, 1)) : year
  const empty = items?.length === 0
  const addYear = <Button h={height} disabled={!data} variant={empty ? 'filled' : 'light'} aria-haspopup="dialog"
    leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}
    onClick={(event) => create({ initial: newYear }, event.currentTarget)}>{text('新建年计划', 'New annual plan')}</Button>
  return <Stack gap="lg" miw={0}>
    <WorkspaceToolbar actions={<>
      <Button h={height} variant="default" disabled={!current} leftSection={<Icon path={mdiCalendarTodayOutline} size={0.8} aria-hidden="true" />}
        onClick={() => current && focusPlan(current.key)}>{text('回到本期', 'Current period')}</Button>
      <RefreshButton label={text('刷新计划列表', 'Refresh plans')} loading={request.isValidating} onClick={refresh} />
      {!empty && addYear}
    </>}>
      <SegmentedControl<PlanFilter> h={height} aria-label={text('计划状态', 'Plan status')} value={filter} onChange={changeFilter}
        data={planFilters.map((value) => ({ value, label: counts ? `${labels[value]} ${counts[value]}` : labels[value] }))} />
    </WorkspaceToolbar>
    {creating && data && <NewEntry {...creating} userId={userId} data={data} close={cancel} show={show} refresh={refresh} />}
    {request.error && <ReadError error={request.error} retry={refresh} loading={request.isValidating} />}
    {phase === 'pending' && <WorkspacePending />}
    {empty && <Empty appearance="panel" mdiPath={mdiCalendarMonthOutline} iconSize={2} action={addYear}
      title={text('还没有计划', 'No plans yet')}
      description={text('先设定年度目标，再依次制定季度、月和周计划。', 'Set annual targets first, then plan quarters, months and weeks.')} />}
    {scope && filter === 'all' && <div className={classes.workspace}>
      <PlanCalendar roots={tree.roots} today={today} scope={scope} select={(key) => setPosition({ scope: key })} />
      <PlanScope scope={scope} today={today} link={link} create={(initial, button) => create({ initial, parent: scope.entry }, button)} />
    </div>}
    {scope && filter !== 'all' && (counts?.[filter] ? planGroups(tree.roots, filter, today).map(({ kind, rows }) => (
      <Stack key={kind} gap="sm">
        <Group gap="xs">
          <Title order={2} size="h4">{names[kind]}</Title>
          <Text c="dimmed" size="sm">{text(`${rows.length} 份`, String(rows.length))}</Text>
        </Group>
        <PlanLedger kind={kind} rows={rows} today={today} link={link} fullDates />
      </Stack>
    )) : <Empty appearance="panel" mdiPath={mdiCalendarMonthOutline} iconSize={2}
      title={text('没有符合该状态的计划', 'No plans match this status')}
      action={<Button variant="light" onClick={() => changeFilter('all')}>{text('查看全部计划', 'Show all plans')}</Button>} />)}
  </Stack>
}
