import { Alert, Badge, Button, Group, Stack, Text, Title } from '@mantine/core'
import { mdiCalendarMonthOutline } from '@mdi/js'
import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { useSWRConfig } from 'swr'
import { usePermission } from '@App/session/useUser'
import { loadModule } from '@Shared/api/moduleApi'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceGuardProvider } from '@Shared/layout/WorkspaceGuard'
import { DetailBackLink } from '@Shared/ui/DetailBackLink'
import { Empty } from '@Shared/ui/Empty'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { entriesUrl, planUrl } from './api/marketingPlansApi'
import { PlanBoard } from './components/PlanBoard'
import { PlanEditor } from './components/PlanEditor'
import type { Dimension } from './components/PlanGroup'
import { PlanList } from './components/PlanList'
import { PlanReview } from './components/PlanReview'
import { usePlanLabels } from './hooks/usePlanLabels'
import { entryFromPlan, isPlanKind, periodFor, type Period, type Plan, type PlanListResponse, type PlanResponse } from './model/plans'
import { planListPath, validDate, type PlanTab } from './public/planLinks'

type Owner = { userId: string; canUseChannels: boolean }

function PlanSection({ userId, period, review }: { userId: string; period: Period; review: boolean }) {
  const text = useBilingualText()
  const { state } = useLocation()
  const { mutate } = useSWRConfig()
  const { names, periodLabel } = usePlanLabels()
  const [active, setActive] = useState<Dimension>('opportunities')
  // A focus refresh must not replace the version or targets under an open editor.
  const [data, setData] = useState<PlanResponse>()
  const [error, setError] = useState<unknown>()
  const [attempt, setAttempt] = useState(0)
  const url = planUrl(period)
  useEffect(() => {
    let current = true
    loadModule<PlanResponse>(url).then((result) => {
      if (current) setData(result)
    }, (reason) => { if (current) setError(reason) })
    return () => { current = false }
  }, [url, attempt])

  const plan = data?.plan
  const back = <DetailBackLink label={text('返回计划列表', 'Back to plans')} to={planListPath}
    state={state?.listKey ? { listKey: state.listKey } : { locatePlan: { kind: period.kind, date: period.start } }} />
  if (!data || !plan) return <Stack gap="md">
    <Group>{back}<Text>{periodLabel(period)}</Text></Group>
    {error ? <ReadError error={error} retry={() => { setError(undefined); setAttempt(attempt + 1) }} />
      : !data ? <WorkspacePending /> : <Empty appearance="panel" iconSize={2.2} mdiPath={mdiCalendarMonthOutline}
        title={period.start > getBusinessToday() ? text('不能创建未来周期的计划', 'Future plans cannot be created')
          : text(`本期还没有${names[period.kind]}，请返回计划列表新建。`, 'No plan for this period. Create it from the plan list.')} />}
  </Stack>
  if (review) return <PlanReview key={plan.id} plan={plan} userId={userId} back={back} />

  const reload = async () => {
    const latest = await loadModule<PlanResponse>(url)
    if (latest.plan?.id !== plan.id || latest.plan.version <= plan.version) throw new Error('Expected a newer plan')
    setData(latest)
  }
  const saved = (next: Plan) => {
    setData({ ...data, plan: next })
    void mutate<PlanListResponse>([entriesUrl, userId], (current) => current && ({
      ...current, items: current.items.map((entry) => entry.id === next.id ? entryFromPlan(next) : entry),
    }), { revalidate: false })
  }
  const toolbar = <>
    {back}
    <Title order={2} fz="var(--app-section-title-size)">{text('计划制定', 'Plan editor')}</Title>
    <Text size="sm" c="dimmed">{names[period.kind]} · {periodLabel(period)}</Text>
    {plan.lateEntry && <Badge color="orange" variant="light">{text('期后补建', 'Added late')}</Badge>}
  </>
  return <PlanEditor key={`${plan.id}/${plan.version}`} initial={data} period={period} userId={userId} toolbar={toolbar}
    active={active} onSelect={setActive} onSaved={saved} reload={reload} />
}

function PlanWorkspace({ tab, ...owner }: Owner & { tab: PlanTab }) {
  const [params] = useSearchParams()
  if (tab !== 'weekly-monthly') return <PlanBoard {...owner} scope={tab} />
  const today = getBusinessToday()
  const create = params.get('create')
  const anchor = params.get('date')
  const date = validDate(anchor) ? anchor : today
  const prefill = isPlanKind(create) ? periodFor(create, date) : undefined
  if (prefill ? prefill.start <= today : !params.has('kind') && !validDate(anchor)) return <PlanList {...owner} prefill={prefill} />
  const kind = params.get('kind')
  const period = prefill ?? periodFor(isPlanKind(kind) ? kind : 'week', date)
  const review = params.get('review') === '1'
  return <PlanSection key={`${period.kind}/${period.start}/${review}`} {...owner} period={period} review={review} />
}

export function Plans({ tab }: { tab: PlanTab }) {
  const text = useBilingualText()
  const location = useLocation()
  const session = usePermission()
  if (session.status === 'pending') return <WorkspacePending />
  if (session.status === 'unavailable') return <ReadError error={session.error} retry={() => void session.mutate()} />
  if (session.status === 'anonymous') return <Alert>
    <Group gap="sm">
      {text('请先登录，再查看市场计划。', 'Sign in to view your plans.')}
      <Button component={Link} to={`/account/login?from=${encodeURIComponent(location.pathname + location.search)}`}>
        {text('登录', 'Sign in')}
      </Button>
    </Group>
  </Alert>
  if (!session.allows('projects.access') || !session.user?.userId) return <Alert color="orange">
    {text('当前账号没有项目管理权限，请联系管理员。', 'Ask an administrator for access to projects.')}
  </Alert>
  const canUseChannels = session.allows('channels.access')
  return <WorkspaceGuardProvider>
    <PlanWorkspace key={`${session.user.userId}/${canUseChannels}`} tab={tab}
      userId={session.user.userId} canUseChannels={canUseChannels} />
  </WorkspaceGuardProvider>
}
