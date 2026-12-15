import { Alert, Anchor, Button, Group, Stack, Text, Title } from '@mantine/core'
import { mdiArrowLeft, mdiArrowRight, mdiCalendarMonthOutline, mdiCalendarWeekOutline, mdiPencilOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { Empty } from '@Components/Empty'
import { MarketGuardProvider, MarketPending, ReadError, useMarketGuard, useMarketText } from '@Components/projects/market'
import { getApiErrorMessage, getBusinessToday, isConflictError, isProjectUnavailable } from '@Components/projects/projectApi'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { usePermission } from '@Hooks/useUser'
import { loadModule } from '@Utils/ModuleApi'
import { readPhase } from '@Utils/readPhase'
import { PlanList } from './PlanList'
import { PlanEditor } from './PlanEditor'
import { dimensions, type Dimension } from './PlanGroup'
import { PlanOverview, PlanProgress } from './PlanProgress'
import { entriesUrl, entryPath, initialDraft, needsInput, periodFor, planListPath, planUrl, savePlan, validDate, type Period, type Plan, type PlanListResponse, type PlanResponse } from './plans'
import classes from './Plans.module.css'

type Owner = { userId: string; canUseChannels: boolean }

function PlanSection({ userId, canUseChannels, period, compact = false }: Owner & { period: Period; compact?: boolean }) {
  const text = useMarketText()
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
  useMarketGuard(false, busy)
  const url = planUrl(period)
  const request = useSWR<PlanResponse>([url, userId, canUseChannels], () => loadModule(url), {
    keepPreviousData: false, revalidateOnFocus: true, dedupingInterval: 0, shouldRetryOnError: false,
  })
  const data = isProjectUnavailable(request.error) ? undefined : request.data
  const plan = data?.plan
  const phase = readPhase({ hasData: Boolean(data), empty: !plan, error: request.error, validating: request.isValidating })
  const pending = plan && needsInput(plan)
  const editing = !compact && data && (editor ?? (pending ? data : undefined))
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
      if (isProjectUnavailable(reason)) void request.mutate()
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const toolbar = <Group gap="sm">
    {!compact && <Button component={Link} variant="subtle" h={40} to={planListPath(pathname)} state={{ listKey: state?.listKey }}
      leftSection={<Icon path={mdiArrowLeft} size={0.8} aria-hidden="true" />}>{text('返回计划列表', 'Back to plans')}</Button>}
    <Title order={2} size="lg">{compact
      ? weekly ? text('本周计划', 'This week') : text('本月计划', 'This month')
      : weekly ? text('周计划', 'Weekly plan') : text('月计划', 'Monthly plan')}</Title>
    <Text size="sm" c="dimmed">{period.start} – {period.end}</Text>
    <RefreshButton label={weekly ? text('刷新周计划', 'Refresh weekly plan') : text('刷新月计划', 'Refresh monthly plan')}
      disabled={busy || !!editor} loading={request.isValidating} onClick={refresh} />
  </Group>
  return <Stack gap="lg" miw={0}>
    {editing ? <PlanEditor initial={editing} period={period} userId={userId} canUseChannels={canUseChannels} toolbar={toolbar}
      active={active} onSelect={setActive} setEditor={setEditor} onSaved={saved} reload={reload} />
      : <Group justify="space-between" gap="sm">
        {toolbar}
        {data && (compact || !plan) ? <Button component={Link} variant={plan ? 'light' : 'filled'} h={40}
          leftSection={!plan && <Icon path={mdiPlus} size={0.8} aria-hidden="true" />}
          rightSection={plan && <Icon path={mdiArrowRight} size={0.8} aria-hidden="true" />}
          to={entryPath(pathname, period, !plan)}>
          {plan ? pending ? text('填写计划', 'Fill in plan') : text('查看计划', 'View plan')
            : weekly ? text('新建周计划', 'New weekly plan') : text('新建月计划', 'New monthly plan')}
        </Button> : data && <Button h={40} disabled={busy} onClick={() => setEditor(data)}
          leftSection={<Icon path={mdiPencilOutline} size={0.8} aria-hidden="true" />}>
          {weekly ? text('编辑周计划', 'Edit weekly plan') : text('编辑月计划', 'Edit monthly plan')}
        </Button>}
      </Group>}
    {request.error && <ReadError error={request.error} loading={request.isValidating} retry={refresh} />}
    {taskError && <Alert color="orange" role="alert">{taskError}</Alert>}
    {phase === 'pending' && <MarketPending />}
    {!editing && plan && !pending && (compact ? <PlanOverview plan={plan} canUseChannels={canUseChannels} />
      : <PlanProgress plan={plan} canUseChannels={canUseChannels} active={active} onSelect={setActive} busy={busy} onToggle={toggleTask} />)}
    {!editing && data && (!plan || pending) && <Empty appearance="panel" iconSize={2.2} mdiPath={weekly ? mdiCalendarWeekOutline : mdiCalendarMonthOutline}
        title={pending ? text('待填写', 'Not filled in') : weekly ? text('这一周还没有计划', 'No plan for this week') : text('这个月还没有计划', 'No plan for this month')}
        description={pending ? text('计划已创建，尚未填写目标和工作安排。', 'This plan has been created, but has no goals yet.')
          : text('新建计划后，点击列表中的条目填写内容。', 'Create a plan, then select its row to fill in the details.')} />}
  </Stack>
}

function PlanWorkspace({ board, ...owner }: Owner & { board: boolean }) {
  const [params] = useSearchParams()
  const today = getBusinessToday()
  if (board) return <div className={classes.board}>
    <PlanSection {...owner} compact period={periodFor('week', today)} />
    <PlanSection {...owner} compact period={periodFor('month', today)} />
  </div>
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
  const text = useMarketText()
  const location = useLocation()
  const session = usePermission()
  if (session.status === 'pending') return <MarketPending />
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
  return inProjects ? workspace : <MarketGuardProvider>{workspace}</MarketGuardProvider>
}
