import { Alert, Button, Text } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { mdiCheck } from '@mdi/js'
import { Icon } from '@mdi/react'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router'
import { AccountView } from '@Components/AccountView'
import { usePageTitle } from '@Hooks/usePageTitle'
import type { AccountVerifyModel } from '@Api'

export function useAccountLink() {
  // Older messages contain literal '+' in standard Base64, not form-encoded spaces.
  const { search } = useLocation()
  const params = new URLSearchParams(search.replaceAll('+', '%2B'))
  const token = params.get('token')
  const email = params.get('email')
  if (!token || !email || token.length % 4 || email.length % 4) return null
  const address = decodeText(email)
  if (!address?.includes('@') || !decodeText(token)) return null
  return { token, email, address }
}

export function AccountLinkRecovery({ reset = false, resumeConfirmation = false }: { reset?: boolean; resumeConfirmation?: boolean }) {
  const { t } = useTranslation()
  const { search } = useLocation()
  return (
    <Button component={Link} to={reset ? '/account/recovery' : '/account/login'}
      state={resumeConfirmation ? { mailConfirmation: search } : undefined} variant="light" fullWidth>
      {t(reset ? 'account.button.request_reset' : 'account.button.back_to_login')}
    </Button>
  )
}

export function InvalidAccountLink({ reset = false }: { reset?: boolean }) {
  const { t } = useTranslation()
  return (
    <AccountView>
      <Alert w="100%" color="red" title={t('account.content.link_invalid')}>
        {t('account.content.link_check')}
      </Alert>
      <AccountLinkRecovery reset={reset} />
    </AccountView>
  )
}

function decodeText(encoded: string) {
  try {
    const bytes = Uint8Array.from(window.atob(encoded), (char) => char.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

export function EmailConfirmation({ action, submit, successPath }: {
  action: 'verify' | 'confirm'
  submit: (data: AccountVerifyModel) => Promise<unknown>
  successPath: string
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const link = useAccountLink()
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<'login' | 'invalid' | 'temporary' | null>(null)
  usePageTitle(t(`account.title.${action}`))

  if (!link) return <InvalidAccountLink />
  const { address: decodeEmail, token, email } = link

  const onSubmit = async (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setFailure(null)
    try {
      await submit({ token, email })
      showNotification({
        color: 'teal',
        title: t(`account.notification.${action}.success`),
        message: decodeEmail,
        icon: <Icon path={mdiCheck} size={1} />,
      })
      navigate(successPath)
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined
      if (action === 'confirm' && status === 401) setFailure('login')
      else setFailure(status === 400 || status === 401 ? 'invalid' : 'temporary')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AccountView onSubmit={onSubmit}>
      <Text fw={500}>{t('account.content.welcome', { decodeEmail })}</Text>
      <Text fw={500}>{t(`account.content.${action}.message`)}</Text>
      <Button mt="lg" type="submit" fullWidth loading={submitting}>
        {t(action === 'verify' ? 'account.button.verify_account' : 'account.button.confirm_email')}
      </Button>
      {failure && (
        <>
          <Alert w="100%" color="red" title={t(`account.notification.${action}.failed`)}>
            {failure === 'invalid' && t('account.content.link_check')}
            {failure === 'temporary' && t('common.error.try_later')}
          </Alert>
          <AccountLinkRecovery resumeConfirmation={failure === 'login'} />
        </>
      )}
    </AccountView>
  )
}
