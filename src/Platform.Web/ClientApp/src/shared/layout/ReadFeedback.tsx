import { Alert, Center, Loader } from '@mantine/core'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { isForbiddenError, isUnauthorizedError } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'

export function WorkspacePending() {
  return <PendingRegion minHeight={140}><Center h={140}><Loader /></Center></PendingRegion>
}

export function ReadError({ error, retry, loading }: { error: unknown; retry: () => void; loading?: boolean }) {
  const text = useBilingualText()
  if (isForbiddenError(error) || isUnauthorizedError(error)) {
    return <Alert color="orange">{text('登录已失效或没有访问权限，请重新登录或联系管理员。', 'Sign in again or ask your administrator for access.')}</Alert>
  }
  return <RetryNotice onRetry={retry} loading={loading} retryLabel={text('重试', 'Retry')}>
    {text('暂时无法读取数据，请重试。', 'Unable to load data. Please try again.')}
  </RetryNotice>
}
