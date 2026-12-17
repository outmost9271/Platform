import { Alert, Anchor, Group, Stack, Title } from '@mantine/core'
import { mdiAccountSearchOutline, mdiCalendarMonthOutline, mdiClipboardCheckOutline, mdiFolderMultipleOutline, mdiTuneVariant } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import useSWR from 'swr'
import { IconTabs } from '@App/layout/IconTabs'
import { WithNavBar } from '@App/layout/WithNavbar'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { usePermission } from '@App/session/useUser'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceGuardProvider } from '@Shared/layout/WorkspaceGuard'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { loadProjectsData, projectsBaseUrl, type ProjectMetadata } from '../api/projectApi'

export default function MarketWorkspace({ section, children }: {
  section: 'projects' | 'leads' | 'plans' | 'approvals' | 'settings' | 'detail'
  children: (meta: ProjectMetadata) => ReactNode
}) {
  const text = useBilingualText()
  const session = usePermission()
  const location = useLocation()
  const navigate = useNavigate()
  const allowed = session.allows('projects.access')
  const metadata = useSWR<ProjectMetadata>(allowed ? [`${projectsBaseUrl}/metadata`, session.user?.userId] : null, ([url]: [string, string]) => loadProjectsData<ProjectMetadata>(url), {
    keepPreviousData: false, shouldRetryOnError: false, refreshInterval: 0, revalidateOnFocus: true,
  })
  const meta = allowed && !isResourceUnavailable(metadata.error) ? metadata.data : undefined
  const approval = meta?.canApprove
  const tabs = [
    { tabKey: 'projects', label: text('项目管理', 'Projects'), icon: <Icon path={mdiFolderMultipleOutline} size={0.85} /> },
    { tabKey: 'leads', label: text('线索池', 'Leads'), icon: <Icon path={mdiAccountSearchOutline} size={0.85} /> },
    { tabKey: 'plans', label: text('周与月计划', 'Weekly and monthly plans'), icon: <Icon path={mdiCalendarMonthOutline} size={0.85} /> },
    ...(approval ? [{ tabKey: 'approvals', label: text('报价审批', 'Approvals'), icon: <Icon path={mdiClipboardCheckOutline} size={0.85} /> }] : []),
    { tabKey: 'settings', label: text('审批设置', 'Approval settings'), icon: <Icon path={mdiTuneVariant} size={0.85} /> },
  ]
  const current = tabs.findIndex((item) => item.tabKey === section)
  const title = text('市场工作', 'Sales workspace')
  usePageTitle(tabs[current]?.label ?? text('项目详情', 'Project details'))

  function content() {
    if (session.status === 'anonymous') return <Alert>
      {text('请先登录，再进入市场工作。', 'Sign in to access the sales workspace.')} {' '}
      <Anchor component={Link} to={`/account/login?from=${encodeURIComponent(location.pathname + location.search)}`}>{text('登录', 'Sign in')}</Anchor>
    </Alert>
    if (session.status === 'pending') return <WorkspacePending />
    if (session.status === 'unavailable') return <ReadError error={session.error} retry={() => void session.mutate()} />
    if (!allowed) return <Alert color="orange">{text('当前账号没有访问权限，请联系管理员。', 'Ask your administrator for access.')}</Alert>
    if (section === 'approvals' && meta && !meta.canApprove) return <Alert color="orange">
      {text('当前账号没有报价审批权限。', 'You cannot review quotes.')} {' '}
      <Anchor component={Link} to="/projects/settings">{text('查看审批设置', 'View approval settings')}</Anchor>
    </Alert>
    return <Stack gap="md">
      {metadata.error && <ReadError error={metadata.error} loading={metadata.isValidating} retry={() => void metadata.mutate()} />}
      {meta ? <WorkspaceGuardProvider key={meta.userId}>{children(meta)}</WorkspaceGuardProvider> : !metadata.error && <WorkspacePending />}
    </Stack>
  }
  return <WithNavBar width="min(90%, 1520px)">
    <Stack pt="xl" pb={56} gap="xl" style={{ minWidth: 0 }}>
      {section === 'detail' ? content() : <IconTabs aria-label={title} active={current < 0 ? null : current} tabs={tabs}
        aside={<Group><Title order={1} fz={25}>{title}</Title></Group>}
        onTabChange={(_, key) => { if (key !== section) void navigate(key === 'projects' ? '/projects' : `/projects/${key}`) }}>
        {content()}
      </IconTabs>}
    </Stack>
  </WithNavBar>
}
