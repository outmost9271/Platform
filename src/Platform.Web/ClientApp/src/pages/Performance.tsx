import { Alert, Button, Group } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { usePermission } from '@App/session/useUser'
import { PerformanceWorkspace } from '@Features/performance'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceGuardProvider } from '@Shared/layout/WorkspaceGuard'

export default function Performance() {
  const { t } = useTranslation()
  const title = t('common.tab.performance')
  const location = useLocation()
  const session = usePermission()
  if (session.allows('performance.access') && session.user?.userId) return (
    <WorkspaceGuardProvider key={session.user.userId}>
      <PerformanceWorkspace title={title} />
    </WorkspaceGuardProvider>
  )
  return <WorkspacePage title={title}>
    {session.status === 'pending' ? <WorkspacePending />
      : session.status === 'unavailable' ? <ReadError error={session.error} retry={() => void session.mutate()} />
        : session.status === 'anonymous' ? <Alert>
            <Group gap="sm">
              请先登录，再查看绩效。
              <Button component={Link} to={`/account/login?from=${encodeURIComponent(location.pathname + location.search)}`}>登录</Button>
            </Group>
          </Alert> : <Alert color="orange">当前账号没有绩效访问权限，请联系管理员。</Alert>}
  </WorkspacePage>
}
