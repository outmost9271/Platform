import { List, Stack, Text } from '@mantine/core'
import { FC } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { AccountLinkRecovery } from '../components/AccountLink'
import { AccountView } from '../components/AccountView'
import { usePageTitle } from '@App/navigation/usePageTitle'

const EmailConfirmationPending: FC = () => {
  const location = useLocation()
  const email = location.state?.email
  const { t } = useTranslation()
  usePageTitle(t('account.title.verify_email'))

  return (
    <AccountView
      width={460}
      title={t('account.content.verify_email.title')}
      titleAction={<AccountLinkRecovery inline />}
    >
      {typeof email === 'string' && email.trim() && (
        <>
          <Text w="100%" size="sm">
            <Trans i18nKey="account.content.verify_email.message" />
          </Text>
          <Text w="100%" size="sm" fw={600} ff="monospace" c="var(--mantine-color-anchor)">
            {email}
          </Text>
        </>
      )}
      <Stack gap="xs" w="100%">
        <Text size="sm" fw={600}>
          {t('account.content.verify_email.not_received.title')}
        </Text>
        <List spacing={4} size="sm" c="dimmed" withPadding>
          <Trans i18nKey="account.content.verify_email.not_received.list">
            <List.Item />
            <List.Item />
          </Trans>
        </List>
      </Stack>
    </AccountView>
  )
}

export default EmailConfirmationPending
