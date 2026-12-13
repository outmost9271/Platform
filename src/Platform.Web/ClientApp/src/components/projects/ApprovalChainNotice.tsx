import { Alert, Button, Stack, Text } from '@mantine/core'
import { mdiAlertCircleOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RetryNotice } from '@Components/ui/RetryNotice'
import type { ApprovalChain } from './approvalChain'

export function ApprovalChainNotice({ chain, isAdmin }: { chain: ApprovalChain; isAdmin: boolean }) {
  const { t } = useTranslation()
  if (chain.status === 'failed') {
    return (
      <RetryNotice loading={chain.retrying} onRetry={chain.retry} retryLabel={t('projects.common.retry')}>
        {t('projects.detail.stage.chain_load_error')}
      </RetryNotice>
    )
  }
  if (chain.status === 'pending') {
    return (
      <PendingRegion minHeight={56}>
        <Text size="xs" c="dimmed" role="status">{t('projects.detail.stage.chain_loading')}</Text>
      </PendingRegion>
    )
  }
  if (chain.status !== 'unconfigured') return null
  return (
    <Alert color="orange" variant="light" icon={<Icon path={mdiAlertCircleOutline} size={0.85} aria-hidden="true" />}>
      <Stack gap="xs">
        <Text size="xs">{t('projects.detail.stage.chain_not_configured')}</Text>
        {isAdmin && (
          <div>
            <Button component={Link} to="/projects/settings" size="xs" variant="default">
              {t('projects.detail.stage.go_settings')}
            </Button>
          </div>
        )}
      </Stack>
    </Alert>
  )
}
