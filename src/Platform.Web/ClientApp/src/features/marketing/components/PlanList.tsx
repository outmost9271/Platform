import { Button, Group, SegmentedControl, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiCalendarMonthOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import useSWR from 'swr'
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
import { entriesUrl } from '../api/marketingPlansApi'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { isPlanKind, periodFor, type Period, type PlanEntry, type PlanListResponse } from '../model/plans'
import { planCounts, planFilters, type PlanFilter } from '../model/planStatus'
import { availableChild, buildPlanTree, calendarScope, currentPlan, periodKey, planGroups } from '../model/planTree'
import { entryPath, planListPath, validDate } from '../public/planLinks'
import { NewEntry } from './NewEntry'
import { PlanCalendar } from './PlanCalendar'
import { PlanLedger, PlanScope } from './PlanLedger'
import classes from '../PlanCalendar.module.css'

type Position = { scope?: string; focus?: string; review?: boolean }
const filterPath = (filter: PlanFilter) => filter === 'all' ? planListPath : `${planListPath}&status=${filter}`

export function PlanList({ userId, prefill }: { userId: string; prefill?: Period }) {
  const text = useBilingualText()
  const { names } = usePlanLabels()
  const { state, search } = useLocation()
  const navigate = useNavigate()
  const today = getBusinessToday()
  const from = state?.locatePlan
  const locate = isPlanKind(from?.kind) && validDate(from?.date) ? periodKey(periodFor(from.kind, from.date)) : undefined
  const { initial, detailLink, remember, onPageLoaded } = useListReturn<Position & { filter: PlanFilter }>({
    scope: locate, focus: locate, filter: 'all',
  }, Infinity)
  const [position, setPosition] = useState<Position>(initial)
  const [creating, setCreating] = useState(prefill)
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
  const selected = tree.nodes.get(position.scope ?? '') ?? currentPlan(tree.nodes, today) ?? tree.roots[0]
  const scope = selected && calendarScope(selected)
  const link = (key: string, review = false) => ({
    ...detailLink({ scope: scope?.key, focus: key, review, filter }),
    ref: key === position.focus && review === Boolean(position.review) ? target : undefined,
  })
  function changeFilter(next: PlanFilter) {
    setPosition({ scope: scope?.key })
    void navigate(filterPath(next), { replace: true })
  }
  function cancel() {
    setCreating(undefined)
    if (prefill) void navigate(planListPath, { replace: true })
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  function onCreated(entry: PlanEntry) {
    const key = periodKey(entry)
    void request.mutate((current) => current && ({
      ...current, items: [entry, ...current.items.filter(({ id }) => id !== entry.id)],
    }), { revalidate: false })
    notifications.show({ color: 'teal', message: text('计划已创建', 'Plan created') })
    void navigate(entryPath(entry), {
      replace: Boolean(prefill), state: remember({ scope: key, focus: key, filter: 'all' }),
    })
  }

  const labels = {
    all: text('全部', 'All'), pending: text('待制定', 'Not planned'), due: text('待复盘（含逾期）', 'Due (incl. overdue)'),
    overdue: text('逾期', 'Overdue'), reviewed: text('已复盘', 'Reviewed'),
  }
  const height = 'var(--app-toolbar-field-size)'
  const create = () => {
    const suggested = scope && filter === 'all' ? availableChild(scope, today) : undefined
    const year = periodFor('year', today)
    setCreating(suggested ?? (tree.nodes.has(periodKey(year)) ? periodFor('week', today) : year))
  }
  return <Stack gap="lg" miw={0} className={classes.list}>
    <WorkspaceToolbar actions={<>
      <RefreshButton label={text('刷新计划列表', 'Refresh plans')} loading={request.isValidating} onClick={refresh} />
      <Button ref={trigger} h={height} disabled={!data} aria-haspopup="dialog" onClick={create}
        leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}>{text('新建计划', 'New plan')}</Button>
    </>}>
      <SegmentedControl<PlanFilter> className={classes.filters} h={height} aria-label={text('计划状态', 'Plan status')} value={filter} onChange={changeFilter}
        data={planFilters.map((value) => ({ value, label: counts ? `${labels[value]} ${counts[value]}` : labels[value] }))} />
    </WorkspaceToolbar>
    {creating && data && <NewEntry initial={creating} data={data} close={cancel} onCreated={onCreated} refresh={refresh} />}
    {request.error && <ReadError error={request.error} retry={refresh} loading={request.isValidating} />}
    {phase === 'pending' && <WorkspacePending />}
    {items?.length === 0 && <Empty appearance="panel" mdiPath={mdiCalendarMonthOutline} iconSize={2}
      title={text('还没有计划', 'No plans yet')}
      description={text('先创建年计划，再依次创建季度、月和周计划。', 'Create an annual plan first, then add quarters, months and weeks.')} />}
    {scope && filter === 'all' && <div className={classes.workspace}>
      <PlanCalendar roots={tree.roots} today={today} scope={scope} select={(key) => setPosition({ scope: key })} />
      <PlanScope scope={scope} today={today} link={link} />
    </div>}
    {scope && filter !== 'all' && (counts?.[filter] ? planGroups(tree.roots, filter, today).map(({ kind, rows }) => (
      <Stack key={kind} gap="sm">
        <Group gap="xs">
          <Title order={2} fz="var(--app-section-title-size)" fw={600}>{names[kind]}</Title>
          <Text c="dimmed" size="sm">{text(`${rows.length} 份`, String(rows.length))}</Text>
        </Group>
        <PlanLedger kind={kind} rows={rows} today={today} link={link} fullDates />
      </Stack>
    )) : <Empty appearance="panel" mdiPath={mdiCalendarMonthOutline} iconSize={2}
      title={text('没有符合该状态的计划', 'No plans match this status')}
      action={<Button variant="light" onClick={() => changeFilter('all')}>{text('查看全部计划', 'Show all plans')}</Button>} />)}
  </Stack>
}
