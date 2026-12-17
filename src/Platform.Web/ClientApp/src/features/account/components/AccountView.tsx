import { Center, Stack } from '@mantine/core'
import { FC, PropsWithChildren } from 'react'
import { useTranslation } from 'react-i18next'
import { LogoHeader } from '@Components/LogoHeader'
import { useDelayedFlag } from '@Components/ui/PendingRegion'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { useConfig } from '@Hooks/useConfig'

// Subscribe to the same configuration as the shell, not its local/default display fallback.
// A confirmed response without a public key is valid; a missing response is not.
export function usePasswordConfig() {
  const { t } = useTranslation()
  const { config: current, ready, error, isValidating, mutate } = useConfig()
  const config = ready && !isValidating && typeof current === 'object' ? current : undefined
  const loading = useDelayedFlag(isValidating && !error)
  const notice = !config && (error || !isValidating) ? (
    <RetryNotice retryLabel={t('common.button.retry')} loading={isValidating} onRetry={() => void mutate()}>
      {t('account.notification.config_failed')}
    </RetryNotice>
  ) : null
  return { config, loading, notice }
}

interface AccountViewProps extends PropsWithChildren {
  width?: number
  onSubmit?: (event: React.SubmitEvent<HTMLFormElement>) => Promise<void>
}

export const AccountView: FC<AccountViewProps> = ({ onSubmit, width = 300, children }) => {
  const content = (
    <Stack gap="xs" align="center">
      {children}
    </Stack>
  )
  return (
    <Center mih="100dvh" py="lg" px="xs">
      <Stack w={width} maw="100%" style={{ overflowWrap: 'anywhere' }}>
        <LogoHeader withLink justify="center" />
        {onSubmit ? <form onSubmit={onSubmit}>{content}</form> : content}
      </Stack>
    </Center>
  )
}
