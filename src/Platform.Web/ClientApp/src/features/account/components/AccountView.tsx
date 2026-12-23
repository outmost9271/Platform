import { Anchor, Group, Paper, Stack, Title } from '@mantine/core'
import { FC, PropsWithChildren } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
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
  link?: { to: string; label: string }
  onSubmit?: (event: React.SubmitEvent<HTMLFormElement>) => Promise<void>
}

export const AccountView: FC<AccountViewProps> = ({ onSubmit, width = 320, title, link, children }) => {
  const content = <Stack gap="sm" align="center" className={classes.content}>{children}</Stack>
  return (
    <Stack component="main" align="center" justify="center" mih="100dvh" py="lg" px="xs" bg="var(--app-nav-surface)">
      <Paper className={classes.panel} radius="lg" maw="100%">
        <Stack w={width} maw="100%">
          <LogoHeader className={classes.brand} withLink justify="center" gap="xs" />
          {title && (
            <Group justify="space-between" gap="xs">
              <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
              {link && <Anchor component={Link} to={link.to} size="sm" fw={500}>{link.label}</Anchor>}
            </Group>
          )}
          {onSubmit ? <form onSubmit={onSubmit} aria-label={title}>{content}</form> : content}
        </Stack>
      </Paper>
    </Stack>
  )
}
