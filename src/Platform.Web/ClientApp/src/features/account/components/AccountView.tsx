import { Container, Group, Paper, Stack, Title } from '@mantine/core'
import { FC, PropsWithChildren, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { LogoHeader } from '@App/layout/LogoHeader'
import { useDelayedFlag } from '@Shared/ui/PendingRegion'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { useConfig } from '@Hooks/useConfig'
import classes from './AccountView.module.css'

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
  title?: string
  titleAction?: ReactNode
  withBrandLink?: boolean
  onSubmit?: (event: React.SubmitEvent<HTMLFormElement>) => Promise<void>
}

// Adapted from Mantine UI's AuthenticationTitle and ForgotPassword (MIT).
export const AccountView: FC<AccountViewProps> = ({ onSubmit, width = 420, title, titleAction, withBrandLink = true, children }) => {
  const content = <Stack gap="sm" align="center" className={classes.content}>{children}</Stack>
  return (
    <Stack component="main" justify="center" mih="100dvh" py="lg" bg="var(--app-nav-surface)">
      <Container size={width} w="100%" className={classes.container}>
        <LogoHeader className={classes.brand} withLink={withBrandLink} justify="center" gap="xs" />
        {title && (
          <Group justify={titleAction ? 'space-between' : 'center'} gap="xs" mt="md">
            <Title order={2} fz="xl" ta="center">{title}</Title>
            {titleAction}
          </Group>
        )}
        <Paper shadow="sm" p={22} mt="lg" radius="md" data-field-surface="page">
          {onSubmit ? <form onSubmit={onSubmit} aria-label={title}>{content}</form> : content}
        </Paper>
      </Container>
    </Stack>
  )
}
