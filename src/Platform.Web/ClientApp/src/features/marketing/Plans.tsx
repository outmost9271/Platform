import { Alert, Anchor, Button, Stack, Text, Title } from '@mantine/core'
import { mdiArrowLeft, mdiCalendarMonthOutline, mdiCalendarWeekOutline, mdiPencilOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { Empty } from '@Shared/ui/Empty'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard, WorkspaceGuardProvider } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { getApiErrorMessage, isConflictError, isResourceUnavailable } from '@Shared/api/httpError'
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
import { entriesUrl, planUrl, savePlan } from './api/marketingPlansApi'
import {
  initialDraft, needsInput, periodFor, type Period, type Plan, type PlanListResponse, type PlanResponse,
} from './model/plans'
import { entryPath, planListPath, validDate } from './public/planLinks'

type Owner = { userId: string; canUseChannels: boolean }

function PlanSection({ userId, canUseChannels, period }: Owner & { period: Period }) {
  const text = useBilingualText()
  const { pathname, state } = useLocation()
  const { mutate } = useSWRConfig()
  const weekly = period.kind === 'week'
  const [active, setActive] = useState<Dimension>(() => {
    const source = state?.marketPlan
    if (source?.workspace === pathname && source.kind === period.kind && source.start === period.start) {
      return dimensions.find((key) => key === source.dimension) ?? 'opportunities'
    }
    return 'opportunities'
  })
  const [editor, setEditor] = useState<PlanResponse>()
  const [taskError, setTaskError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  useWorkspaceGuard(false, busy)
  const url = planUrl(period)
  const request = useSWR<PlanResponse>([url, userId, canUseChannels], () => loadModule(url), {
    keepPreviousData: false, revalidateOnFocus: true, dedupingInterval: 0, shouldRetryOnError: false,
  })
  const data = isResourceUnavailable(request.error) ? undefined : request.data
  const plan = data?.plan
  const phase = readPhase({ hasData: Boolean(data), empty: !plan, error: request.error, validating: request.isValidating })
  const pending = plan && needsInput(plan)
  const editing = data && (editor ?? (pending ? data : undefined))
  const refresh = () => {
    setTaskError('')
    void request.mutate()
  }
  async function reload() {
    const latest = await loadModule<PlanResponse>(url)
    if (!latest.plan || latest.plan.kind !== period.kind || latest.plan.start !== period.start ||
      (editor?.plan && (editor.plan.id !== latest.plan.id || editor.plan.version >= latest.plan.version))) {
      throw new Error('Expected the newer plan for this period')
    }
    await request.mutate(latest, { revalidate: false })
  }
  function saved(next: Plan) {
    setEditor(undefined)
    setTaskError('')
    void request.mutate({ requestToken: data!.requestToken, plan: next }, { revalidate: false })
    // Returning to the cached list should never briefly show a just-filled row as pending.
    void mutate<PlanListResponse>([entriesUrl, userId], (current) => current && ({
      ...current, items: current.items.map((entry) => entry.id === next.id ? { ...entry, version: next.version,
        opportunityCount: next.opportunityCount, opportunityAmount: next.opportunityAmount } : entry),
    }), { revalidate: false })
  }
  async function toggleTask(index: number) {
    if (!data || !plan || locked.current) return
    locked.current = true
    setBusy(true)
    setTaskError('')
    const draft = initialDraft(plan)
    draft.tasks = plan.tasks.map((task, i) => i === index ? { ...task, completed: !task.completed } : task)
    try {
      saved(await savePlan(period, data, draft))
    } catch (reason) {
      setTaskError(isConflictError(reason) ? text('计划已被修改，请刷新后重新勾选。', 'This plan changed. Refresh before checking tasks.')
        : getApiErrorMessage(reason, text('未能确认任务状态，请刷新核对。', 'Could not confirm the update. Refresh to check.')))
      if (isResourceUnavailable(reason)) void request.mutate()
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const toolbar = <>
    <Button component={Link} variant="subtle" h="var(--app-toolbar-field-size)" to={planListPath(pathname)} state={{ listKey: state?.listKey }}
      leftSection={<Icon path={mdiArrowLeft} size={0.85} aria-hidden="true" />}>{text('返回计划列表', 'Back to plans')}</Button>
    <Title order={2} fz="var(--app-section-title-size)">{weekly ? text('周计划', 'Weekly plan') : text('月计划', 'Monthly plan')}</Title>
    <Text size="sm" c="dimmed">{period.start} – {period.end}</Text>
    <RefreshButton label={weekly ? text('刷新周计划', 'Refresh weekly plan') : text('刷新月计划', 'Refresh monthly plan')}
      disabled={busy || !!editor} loading={request.isValidating} onClick={refresh} />
  </>
  return <Stack gap="md" miw={0}>
    {editing ? <PlanEditor initial={editing} period={period} userId={userId} canUseChannels={canUseChannels} toolbar={toolbar}
      active={active} onSelect={setActive} setEditor={setEditor} onSaved={saved} reload={reload} />
      : <WorkspaceToolbar actions={data && (!plan ? (
        <Button component={Link} h="var(--app-toolbar-field-size)" leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}
          to={entryPath(pathname, period, true)}>
          {weekly ? text('新建周计划', 'New weekly plan') : text('新建月计划', 'New monthly plan')}
        </Button>
      ) : (
        <Button h="var(--app-toolbar-field-size)" disabled={busy} onClick={() => setEditor(data)}
          leftSection={<Icon path={mdiPencilOutline} size={0.85} aria-hidden="true" />}>
          {weekly ? text('编辑周计划', 'Edit weekly plan') : text('编辑月计划', 'Edit monthly plan')}
        </Button>
      ))}>
        {toolbar}
      </WorkspaceToolbar>}
    {request.error && <ReadError error={request.error} loading={request.isValidating} retry={refresh} />}
    {taskError && <Alert color="orange" role="alert">{taskError}</Alert>}
    {phase === 'pending' && <WorkspacePending />}
    {!editing && plan && <PlanProgress plan={plan} canUseChannels={canUseChannels} active={active} onSelect={setActive} busy={busy} onToggle={toggleTask} />}
    {!editing && data && !plan && <Empty appearance="panel" iconSize={2.2} mdiPath={weekly ? mdiCalendarWeekOutline : mdiCalendarMonthOutline}
      title={weekly ? text('这一周还没有计划', 'No plan for this week') : text('这个月还没有计划', 'No plan for this month')}
      description={text('新建计划后，点击列表中的条目填写内容。', 'Create a plan, then select its row to fill in the details.')} />}
  </Stack>
}

function PlanWorkspace({ board, ...owner }: Owner & { board: boolean }) {
  const [params] = useSearchParams()
  const today = getBusinessToday()
  if (board) return <PlanBoard {...owner} />
  const create = params.get('create')
  const anchor = params.get('date')
  const date = validDate(anchor) ? anchor : today
  const prefill = create === 'week' || create === 'month' ? periodFor(create, date) : undefined
  if (prefill || (!params.has('kind') && !validDate(anchor))) return <PlanList {...owner} prefill={prefill} />
  const period = periodFor(params.get('kind') === 'month' ? 'month' : 'week', date)
  return <PlanSection key={`${period.kind}/${period.start}`} {...owner} period={period} />
}

/** Both entry points use the same personal plan, cache key and leave guard. */
export function Plans({ board = false, inProjects = false }: { board?: boolean; inProjects?: boolean }) {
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
  const workspace = <PlanWorkspace key={`${session.user.userId}/${canUseChannels}`} board={board}
    userId={session.user.userId} canUseChannels={canUseChannels} />
  return inProjects ? workspace : <WorkspaceGuardProvider>{workspace}</WorkspaceGuardProvider>
}
