import { Button, Stack } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiCalendarMonthOutline, mdiCalendarTodayOutline, mdiPlus, mdiUnfoldLessHorizontal, mdiUnfoldMoreHorizontal } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { useListReturn } from '@App/navigation/useListReturn'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { readPhase } from '@Shared/utils/readPhase'
import { entriesUrl, planUrl } from '../api/marketingPlansApi'
import { ancestorsOf, isPlanKind, needsInput, periodFor, shiftDate, type Period, type PlanEntry, type PlanListResponse } from '../model/plans'
import { buildPlanTree, currentPath, periodKey } from '../model/planTree'
import { planListPath, validDate } from '../public/planLinks'
import { NewEntry } from './NewEntry'
import { PlanTreeTable, type Creation } from './PlanTreeTable'

export function PlanList({ userId, canUseChannels, prefill }: {
  userId: string; canUseChannels: boolean; prefill?: Period
}) {
  const text = useBilingualText()
  const { state } = useLocation()
  const navigate = useNavigate()
  const { mutate } = useSWRConfig()
  const today = getBusinessToday()
  const path = currentPath(today)
  const from = state?.locatePlan
  const locate = isPlanKind(from?.kind) && validDate(from?.date) ? periodFor(from.kind, from.date) : undefined
  // Keep the entire tree on one page. Only period keys and scroll position travel back from the detail view.
  const { initial, detailLink, onPageLoaded, page, setPage } = useListReturn<string[]>(
    locate ? ancestorsOf(locate).map(periodKey) : path.slice(0, 3), Infinity)
  const [expanded, setExpanded] = useState(() => new Set(initial))
  const [creating, setCreating] = useState<Creation | undefined>(() => prefill && { initial: prefill })
  const trigger = useRef<HTMLButtonElement | null>(null)
  const [highlight, setHighlight] = useState(() => locate && periodKey(locate))
  const request = useSWR<PlanListResponse>([entriesUrl, userId], () => loadModule(entriesUrl), {
    keepPreviousData: false, dedupingInterval: 0, shouldRetryOnError: false,
    onSuccess: (response) => onPageLoaded({ total: response.items.length }),
  })
  const data = isResourceUnavailable(request.error) ? undefined : request.data
  const items = data?.items
  const tree = useMemo(() => buildPlanTree(items ?? []), [items])
  const phase = readPhase({ hasData: Boolean(data), empty: items?.length === 0, error: request.error, validating: request.isValidating })
  const refresh = () => void request.mutate()
  if (!tree) return <ReadError error={new Error('Invalid plan hierarchy')} retry={refresh} loading={request.isValidating} />
  const current = path.findLast((key) => tree.nodes.has(key))

  function toggle(key: string) {
    setHighlight(undefined)
    const next = new Set(expanded)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setExpanded(next)
  }
  const goToCurrent = () => {
    if (!current) return
    // The current week can start in the preceding month, quarter or year.
    const ancestors = tree.nodes.get(current)!.ancestors.map((node) => node.key)
    setExpanded(new Set([...path.slice(0, 3), ...ancestors]))
    setHighlight(current)
  }
  function create(creation: Creation, button: HTMLButtonElement) {
    trigger.current = button
    setHighlight(undefined)
    setCreating(creation)
  }
  function close() {
    setCreating(undefined)
    if (prefill) void navigate(planListPath, { replace: true })
  }
  function cancel() {
    close()
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  function show(entry: PlanEntry, created: boolean) {
    if (!data) return
    if (created) {
      const next = [entry, ...data.items.filter(({ id }) => id !== entry.id)]
      void request.mutate({ ...data, items: next })
      void mutate([planUrl(entry), userId, canUseChannels], undefined, { revalidate: false })
      notifications.show({ color: 'teal', message: needsInput(entry) ? text('计划已创建，点击条目填写。', 'Plan created. Select its row to fill it in.')
        : text('计划已创建', 'Plan created') })
    }
    setExpanded(new Set([...expanded, ...ancestorsOf(entry).map(periodKey)]))
    setHighlight(periodKey(entry))
    close()
  }

  const height = 'var(--app-toolbar-field-size)'
  const year = periodFor('year', today)
  const newYear = tree.nodes.has(periodKey(year)) ? periodFor('year', shiftDate('year', today, 1)) : year
  return <Stack gap="md" miw={0}>
    <WorkspaceToolbar actions={
      <Button h={height} disabled={!data} aria-haspopup="dialog" leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}
        onClick={(event) => create({ initial: newYear }, event.currentTarget)}>{text('新建年计划', 'New annual plan')}</Button>
    }>
      <Button h={height} variant="default" leftSection={<Icon path={mdiUnfoldMoreHorizontal} size={0.8} aria-hidden="true" />}
        disabled={tree.branches.every((key) => expanded.has(key))}
        onClick={() => { setExpanded(new Set(tree.branches)); setHighlight(undefined) }}>{text('全部展开', 'Expand all')}</Button>
      <Button h={height} variant="default" leftSection={<Icon path={mdiUnfoldLessHorizontal} size={0.8} aria-hidden="true" />}
        disabled={!tree.branches.some((key) => expanded.has(key))}
        onClick={() => { setExpanded(new Set()); setHighlight(undefined) }}>{text('全部收起', 'Collapse all')}</Button>
      <Button h={height} variant="light" disabled={!current} leftSection={<Icon path={mdiCalendarTodayOutline} size={0.8} aria-hidden="true" />}
        onClick={goToCurrent}>{text('回到本期', 'Current period')}</Button>
      <RefreshButton label={text('刷新计划列表', 'Refresh plans')} loading={request.isValidating} onClick={refresh} />
    </WorkspaceToolbar>
    {creating && data && <NewEntry {...creating} data={data} close={cancel} show={show} refresh={refresh} />}
    {request.error && <ReadError error={request.error} retry={refresh} loading={request.isValidating} />}
    {phase === 'pending' && <WorkspacePending />}
    {items?.length === 0 && <Empty appearance="panel" mdiPath={mdiCalendarMonthOutline} iconSize={2}
      title={text('还没有计划', 'No plans yet')}
      description={text('先新建年计划，再从对应的计划旁依次新建季度、月和周计划。', 'Create an annual plan, then add quarters, months and weeks from their parent rows.')} />}
    {items && items.length > 0 && <>
      <PlanTreeTable roots={tree.roots} today={today} expanded={expanded} toggle={toggle} highlight={highlight}
        detailLink={detailLink([...expanded])} create={create} />
      <ListFooter total={items.length} page={page} pageSize={items.length} onPageChange={setPage}>
        {text(`共 ${items.length} 份计划`, `${items.length} plans`)}
      </ListFooter>
    </>}
  </Stack>
}
