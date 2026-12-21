import { Alert, Anchor, Badge, Button, Stack, Text, Title } from '@mantine/core'
import { mdiCalendarMonthOutline, mdiCalendarWeekOutline, mdiPencilOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { DetailBackLink } from '@Shared/ui/DetailBackLink'
import { Empty } from '@Shared/ui/Empty'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceGuardProvider } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { usePermission } from '@App/session/useUser'
import { loadModule } from '@Shared/api/moduleApi'
import { readPhase } from '@Shared/utils/readPhase'
import { PlanBoard } from './components/PlanBoard'
import { PlanList } from './components/PlanList'
import { PlanEditor } from './components/PlanEditor'
import { dimensions, type Dimension } from './components/PlanGroup'
import { PlanProgress } from './components/PlanProgress'
import { PlanReview } from './components/PlanReview'
import { entriesUrl, planUrl } from './api/marketingPlansApi'
import {
  entryFromPlan, isPlanKind, needsInput, periodFor, type Period, type Plan, type PlanListResponse, type PlanResponse,
} from './model/plans'
import { entryPath, planListPath, planWorkspace, validDate } from './public/planLinks'
import { usePlanLabels } from './hooks/usePlanLabels'

type Owner = { userId: string; canUseChannels: boolean }

function PlanSection({ userId, period }: { userId: string; period: Period }) {
  const text = useBilingualText()
  const { state } = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { mutate } = useSWRConfig()
  const { names, action, periodLabel } = usePlanLabels()
  const [active, setActive] = useState<Dimension>(() => {
    const source = state?.marketPlan
    if (source?.workspace === planWorkspace && source.kind === period.kind && source.start === period.start) {
      return dimensions.find((key) => key === source.dimension) ?? 'opportunities'
    }
    return 'opportunities'
  })
  const [editor, setEditor] = useState<PlanResponse>()
  const url = planUrl(period)
  const request = useSWR<PlanResponse>([url, userId], () => loadModule(url), {
    keepPreviousData: false, revalidateOnFocus: true, dedupingInterval: 0, shouldRetryOnError: false,
  })
  const data = isResourceUnavailable(request.error) ? undefined : request.data
  const plan = data?.plan
  const phase = readPhase({ hasData: Boolean(data), empty: !plan, error: request.error, validating: request.isValidating })
  const pending = plan && needsInput(plan)
  const today = getBusinessToday()
  const ended = period.end < today
  const future = period.start > today
  const editable = plan && !plan.closedAt && (!ended || plan.lateEntry)
  const editing = data && (editor ?? (pending && editable ? data : undefined))
  const refresh = () => { void request.mutate() }
  async function reload() {
    const latest = await loadModule<PlanResponse>(url)
    if (!latest.plan || latest.plan.kind !== period.kind || latest.plan.start !== period.start ||
      (editor?.plan && (editor.plan.id !== latest.plan.id || (!latest.plan.closedAt && editor.plan.version >= latest.plan.version && (!ended || latest.plan.lateEntry))))) {
      throw new Error('Expected the newer plan for this period')
    }
    await request.mutate(latest, { revalidate: false })
  }
  function saved(next: Plan) {
    setEditor(undefined)
    void request.mutate({ ...data!, plan: next }, { revalidate: false })
    // Returning to the cached list should never briefly show a just-filled row as pending.
    void mutate<PlanListResponse>([entriesUrl, userId], (current) => current && ({
      ...current, items: current.items.map((entry) => entry.id === next.id ? entryFromPlan(next) : entry),
    }), { revalidate: false })
  }

  const back = <DetailBackLink label={text('返回计划列表', 'Back to plans')} to={planListPath}
    state={state?.listKey ? { listKey: state.listKey } : { locatePlan: { kind: period.kind, date: period.start } }} />
  if (plan && params.get('review') === '1') return <PlanReview key={plan.id} plan={plan} userId={userId} back={back}
    exit={() => void navigate(entryPath(period), { state, replace: true })} />
  const review = plan && <Button component={Link} to={`${entryPath(period)}&review=1`} state={state}
    variant={ended || plan.closedAt ? 'filled' : 'light'} h="var(--app-toolbar-field-size)">
    {plan.closedAt ? text('查看完结记录', 'View archive') : ended ? pending ? text('未填报完结', 'Close unfilled') : text('完结计划', 'Review and close')
      : text('完结预览', 'Preview review')}
  </Button>
  const toolbar = <>
    {back}
    <Title order={2} fz="var(--app-section-title-size)">{names[period.kind]}</Title>
    <Text size="sm" c="dimmed">{periodLabel(period)}</Text>
    {plan?.lateEntry && <Badge color="orange" variant="light">{text('期后补建', 'Added late')}</Badge>}
    {plan?.closedAt && <Badge color="teal" variant="light">{text('已完结', 'Closed')}</Badge>}
    {pending && editing && ended && review}
    <RefreshButton label={action(period.kind, '刷新', 'Refresh')}
      disabled={!!editor} loading={request.isValidating} onClick={refresh} />
  </>
  return <Stack gap="md" miw={0}>
    {editing ? <PlanEditor initial={editing} period={period} userId={userId} toolbar={toolbar}
      active={active} onSelect={setActive} setEditor={setEditor} onSaved={saved} reload={reload} />
      : <WorkspaceToolbar actions={data && (!plan ? (
        !future && <Button component={Link} h="var(--app-toolbar-field-size)" leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}
          to={entryPath(period, true)}>
          {text('新建计划', 'New plan')}
        </Button>
      ) : (
        <>{editable && <Button h="var(--app-toolbar-field-size)" onClick={() => setEditor(data)}
          leftSection={<Icon path={mdiPencilOutline} size={0.85} aria-hidden="true" />}>
          {action(period.kind, '编辑', 'Edit')}
        </Button>}{review}</>
      ))}>
        {toolbar}
      </WorkspaceToolbar>}
    {request.error && <ReadError error={request.error} loading={request.isValidating} retry={refresh} />}
    {phase === 'pending' && <WorkspacePending />}
    {!editing && pending && <Alert color="orange">{text('本周未填报，不按零目标统计。', 'No targets were submitted for this week.')}</Alert>}
    {!editing && !pending && plan && <PlanProgress plan={plan} parentAmount={data.parentAmount}
      active={active} onSelect={setActive} />}
    {!editing && data && !plan && <Empty appearance="panel" iconSize={2.2} mdiPath={period.kind === 'week' ? mdiCalendarWeekOutline : mdiCalendarMonthOutline}
      title={future ? text('不能创建未来周期的计划', 'Future plans cannot be created')
        : text(`本期还没有${names[period.kind]}`, `No ${names[period.kind].toLowerCase()} for this period`)} />}
  </Stack>
}

function PlanWorkspace({ board, ...owner }: Owner & { board: boolean }) {
  const [params] = useSearchParams()
  const today = getBusinessToday()
  if (board) return <PlanBoard {...owner} />
  const create = params.get('create')
  const anchor = params.get('date')
  const date = validDate(anchor) ? anchor : today
  const prefill = isPlanKind(create) ? periodFor(create, date) : undefined
  if (prefill ? prefill.start <= today : !params.has('kind') && !validDate(anchor)) return <PlanList {...owner} prefill={prefill} />
  const kind = params.get('kind')
  const period = prefill ?? periodFor(isPlanKind(kind) ? kind : 'week', date)
  return <PlanSection key={`${period.kind}/${period.start}`} {...owner} period={period} />
}

export function Plans({ board }: { board: boolean }) {
  const text = useBilingualText()
  const location = useLocation()
  const session = usePermission()
  if (session.status === 'pending') return <WorkspacePending />
  if (session.status === 'unavailable') return <ReadError error={session.error} retry={() => void session.mutate()} />
  if (session.status === 'anonymous') return <Alert>
    {text('请先登录，再查看市场计划。', 'Sign in to view your plans.')} {' '}
    <Anchor component={Link} to={`/account/login?from=${encodeURIComponent(location.pathname + location.search)}`}>{text('登录', 'Sign in')}</Anchor>
  </Alert>
  if (!session.allows('projects.access') || !session.user?.userId) return <Alert color="orange">
    {text('当前账号没有市场工作权限，请联系管理员。', 'Ask an administrator for access to the sales workspace.')}
  </Alert>
  const canUseChannels = session.allows('channels.access')
  return <WorkspaceGuardProvider>
    <PlanWorkspace key={`${session.user.userId}/${canUseChannels}`} board={board}
      userId={session.user.userId} canUseChannels={canUseChannels} />
  </WorkspaceGuardProvider>
}
