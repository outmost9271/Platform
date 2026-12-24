import { Alert, Button, Group, Skeleton } from '@mantine/core'
import { Link } from 'react-router'
import { useUser } from '@App/session/useUser'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { DailyReportsWorkspace } from './DailyReportsWorkspace'

export function DailyReportSection() {
  const text = useBilingualText()
  const { user, status, mutate, isValidating } = useUser()

  if (status === 'authenticated' && user?.userId) {
    return <DailyReportsWorkspace key={user.userId} selfId={user.userId} />
  }

  if (status === 'pending') {
    return (
      <PendingRegion minHeight={160}>
        <Skeleton h={160} radius="md" />
      </PendingRegion>
    )
  }

  if (status === 'unavailable') {
    return (
      <RetryNotice
        onRetry={() => void mutate()}
        loading={isValidating}
        retryLabel={text('重试', 'Retry')}
      >
        {text('暂时无法确认登录状态，请重试。', 'Unable to verify your session. Please try again.')}
      </RetryNotice>
    )
  }

  return (
    <Alert>
      <Group gap="sm" justify="space-between" wrap="wrap">
        <span>{text('请先登录后查看或填写日报。', 'Sign in to view or write daily reports.')}</span>
        <Button component={Link} to="/account/login" size="sm">
          {text('前往登录', 'Sign in')}
        </Button>
      </Group>
    </Alert>
  )
}
