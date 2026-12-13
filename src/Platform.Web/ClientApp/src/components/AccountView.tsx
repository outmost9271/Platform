import { Center, Stack } from '@mantine/core'
import { FC, PropsWithChildren } from 'react'
import { useTranslation } from 'react-i18next'
import { LogoHeader } from '@Components/LogoHeader'
import { useDelayedFlag } from '@Components/ui/PendingRegion'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { OnceSWRConfig } from '@Hooks/useConfig'
import api from '@Api'

// Subscribe to the same configuration as the shell, not its local/default display fallback.
// A confirmed response without a public key is valid; a missing response is not.
export function usePasswordConfig() {
  const { t } = useTranslation()
  const { data, error, isValidating, mutate } = api.info.useInfoGetClientConfig({
    ...OnceSWRConfig,
    revalidateIfStale: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
  })
  const config = !error && !isValidating && data && typeof data === 'object' ? data : undefined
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
        <LogoHeader homeLink justify="center" />
        {onSubmit ? <form onSubmit={onSubmit}>{content}</form> : content}
      </Stack>
    </Center>
  )
}
