import { Button, PasswordInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { mdiCheck } from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { AccountLinkRecovery, InvalidAccountLink, useAccountLink } from '@Components/AccountLink'
import { AccountView } from '@Components/AccountView'
import { StrengthPasswordInput } from '@Components/StrengthPasswordInput'
import { encryptApiData } from '@Utils/Crypto'
import { showErrorMsg } from '@Utils/Shared'
import { useConfig } from '@Hooks/useConfig'
import { usePageTitle } from '@Hooks/usePageTitle'
import { usePasswordConfirmation } from '@Hooks/usePasswordConfirmation'
import api from '@Api'

const Reset: FC = () => {
  const link = useAccountLink()
  const navigate = useNavigate()
  const { password, setPassword, confirmationProps, validateConfirmation } = usePasswordConfirmation()
  const [submitting, setSubmitting] = useState(false)
  const [failed, setFailed] = useState(false)
  const { t } = useTranslation()
  const { config } = useConfig()
  usePageTitle(t('account.title.reset'))

  if (!link) return <InvalidAccountLink reset />

  const onReset = async (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting || !validateConfirmation()) return
    setSubmitting(true)
    setFailed(false)
    try {
      await api.account.accountPasswordReset({
        rToken: link.token,
        email: link.email,
        password: await encryptApiData(t, password, config.apiPublicKey),
      })
      showNotification({
        color: 'teal',
        title: t('account.notification.reset.success.title'),
        message: t('account.notification.reset.success.message'),
        icon: <Icon path={mdiCheck} size={1} />,
      })
      navigate('/account/login')
    } catch (e) {
      setFailed(true)
      showErrorMsg(e, t)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AccountView onSubmit={onReset}>
      <StrengthPasswordInput value={password} onChange={setPassword} disabled={submitting} />
      <PasswordInput {...confirmationProps} w="100%" disabled={submitting} />
      <Button type="submit" fullWidth loading={submitting}>
        {t('account.button.reset')}
      </Button>
      {failed && <AccountLinkRecovery reset />}
    </AccountView>
  )
}

export default Reset
