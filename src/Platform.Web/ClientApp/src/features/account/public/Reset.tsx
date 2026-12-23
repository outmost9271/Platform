import { Button, PasswordInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { mdiCheck } from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { AccountLinkRecovery, InvalidAccountLink, useAccountLink } from '../components/AccountLink'
import { AccountView, usePasswordConfig } from '../components/AccountView'
import { StrengthPasswordInput } from '@Shared/ui/StrengthPasswordInput'
import { encryptApiData } from '@Shared/api/Crypto'
import { showErrorMsg } from '@Shared/api/clientErrors'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { usePasswordConfirmation } from '../hooks/usePasswordConfirmation'
import api from '@Api'

const Reset: FC = () => {
  const link = useAccountLink()
  const navigate = useNavigate()
  const { password, setPassword, confirmationProps, validateConfirmation } = usePasswordConfirmation()
  const [submitting, setSubmitting] = useState(false)
  const [failed, setFailed] = useState(false)
  const { t } = useTranslation()
  const { config, loading, notice } = usePasswordConfig()
  usePageTitle(t('account.title.reset'))

  if (!link) return <InvalidAccountLink reset />

  const onReset = async (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!config || submitting || !validateConfirmation()) return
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
    <AccountView title={t('account.title.reset')} onSubmit={onReset}>
      <StrengthPasswordInput value={password} onChange={setPassword} disabled={submitting} />
      <PasswordInput {...confirmationProps} w="100%" disabled={submitting} />
      {notice}
      <Button type="submit" fullWidth loading={submitting || loading} disabled={!config || submitting}>
        {t('account.button.reset')}
      </Button>
      {failed && <AccountLinkRecovery reset />}
    </AccountView>
  )
}

export default Reset
