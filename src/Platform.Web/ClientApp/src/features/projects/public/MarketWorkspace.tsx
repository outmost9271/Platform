import { Alert, Button, Group, Stack } from '@mantine/core'
import { mdiArchiveOutline, mdiClipboardCheckOutline, mdiFolderMultipleOutline, mdiTuneVariant } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Role } from '@Api'
import { WithNavBar } from '@App/layout/WithNavbar'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { usePermission } from '@App/session/useUser'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceGuardProvider } from '@Shared/layout/WorkspaceGuard'
import { isResourceUnavailable } from '@Shared/api/httpError'
import type { ProjectMetadata } from '../api/projectApi'
import { useProjectMetadata } from '../hooks/useProjectMetadata'
import { isProjectBoard } from '../model/projectBoard'

export default function MarketWorkspace({ section, children }: {
  section: 'projects' | 'approvals' | 'settings' | 'fxiaoke' | 'detail'
  children: (meta: ProjectMetadata) => ReactNode
}) {
  const { t } = useTranslation()
  const text = useBilingualText()
  const session = usePermission()
  const location = useLocation()
  const navigate = useNavigate()
  const allowed = session.allows('projects.access')
  const metadata = useProjectMetadata(allowed ? session.user?.userId : undefined)
  const data = allowed && !isResourceUnavailable(metadata.error) ? metadata.data : undefined
  const meta = data?.canReadChannels && !session.allows('channels.access') ? { ...data, canReadChannels: false } : data
  const approval = meta?.canApprove
  const canReadFxiaoke = session.role === Role.Admin && meta?.isAdmin
  const tabs = [
    { tabKey: 'projects', label: text('项目管理', 'Projects'), icon: mdiFolderMultipleOutline },
    ...(approval ? [{ tabKey: 'approvals', label: text('报价审批', 'Approvals'), icon: mdiClipboardCheckOutline }] : []),
    { tabKey: 'settings', label: text('审批设置', 'Approval settings'), icon: mdiTuneVariant },
    ...(canReadFxiaoke ? [{ tabKey: 'fxiaoke', label: text('纷享项目', 'Fxiaoke projects'), icon: mdiArchiveOutline }] : []),
  ]
  const current = tabs.findIndex((item) => item.tabKey === section)
  const title = t('common.tab.projects')
  const params = new URLSearchParams(location.search)
  const quoteDetail = section === 'detail' && params.get('view') === 'quote' && params.has('quoteId')
  const grouped = section === 'projects' && location.pathname !== '/projects/new' && isProjectBoard(params)
  usePageTitle(grouped ? text('项目看板', 'Project board') : quoteDetail ? text('报价单', 'Quote') :
    section === 'detail' ? text('项目详情', 'Project details') : tabs[current]?.label ?? title)

  function content() {
    if (session.status === 'anonymous') return <Alert>
      <Group gap="sm">
        {text('请先登录，再进入项目管理。', 'Sign in to access projects.')}
        <Button component={Link} to={`/account/login?from=${encodeURIComponent(location.pathname + location.search)}`}>
          {text('登录', 'Sign in')}
        </Button>
      </Group>
    </Alert>
    if (session.status === 'pending') return <WorkspacePending />
    if (session.status === 'unavailable') return <ReadError error={session.error} retry={() => void session.mutate()} />
    if (!allowed || (section === 'fxiaoke' && meta && !canReadFxiaoke)) {
      return <Alert color="orange">{text('当前账号没有访问权限，请联系管理员。', 'Ask your administrator for access.')}</Alert>
    }
    if (section === 'approvals' && meta && !meta.canApprove) return <Alert color="orange">
      <Group gap="sm">
        {text('当前账号没有报价审批权限。', 'You cannot review quotes.')}
        <Button component={Link} to="/projects/settings" variant="default">{text('查看审批设置', 'View approval settings')}</Button>
      </Group>
    </Alert>
    return <Stack gap="md">
      {metadata.error && <ReadError error={metadata.error} loading={metadata.isValidating} retry={() => void metadata.mutate()} />}
      {meta ? <WorkspaceGuardProvider key={meta.userId}>{children(meta)}</WorkspaceGuardProvider> : !metadata.error && <WorkspacePending />}
    </Stack>
  }
  if (section === 'detail') return <WithNavBar>{content()}</WithNavBar>
  return <WorkspacePage title={title} navigation={{
    tabs,
    active: current < 0 ? null : current,
    onTabChange: (_, key) => { if (key !== section) void navigate(key === 'projects' ? '/projects' : `/projects/${key}`) },
  }}>
    {content()}
  </WorkspacePage>
}
