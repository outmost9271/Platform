import { Anchor, Button, TextInput } from '@mantine/core'
import { useInputState } from '@mantine/hooks'
import { showNotification, updateNotification } from '@mantine/notifications'
import { mdiCheck, mdiClose } from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { AccountView } from '../components/AccountView'
import { Captcha, useCaptchaRef } from '../components/Captcha'
import { tryGetErrorMsg } from '@Shared/api/clientErrors'
import { usePageTitle } from '@App/navigation/usePageTitle'
import api from '@Api'
import misc from '@Shared/styles/Misc.module.css'

const Recovery: FC = () => {
  const [email, setEmail] = useInputState('')
  const [disabled, setDisabled] = useState(false)
  const { captchaRef, ready, setReady, getToken, cleanUp } = useCaptchaRef()

  const { t } = useTranslation()

  usePageTitle(t('account.title.recovery'))

  const onRecovery = async (event: React.SyntheticEvent) => {
    event.preventDefault()
    if (disabled || !ready) return

    const { valid, token } = await getToken()
    if (!valid) return

    setDisabled(true)

    showNotification({
      color: 'orange',
      id: 'recovery-status',
      title: t('account.notification.captcha.request_sent.title'),
      message: t('account.notification.captcha.request_sent.message'),
      loading: true,
      autoClose: false,
    })

    try {
      await api.account.accountRecovery({
        email,
        challenge: token,
      })

      updateNotification({
        id: 'recovery-status',
        color: 'teal',
        title: t('common.email.sent.title'),
        message: t('common.email.sent.message'),
        icon: <Icon path={mdiCheck} size={1} />,
        loading: false,
        autoClose: true,
      })
      cleanUp(true)
    } catch (err: any) {
      updateNotification({
        id: 'recovery-status',
        color: 'red',
        title: t('common.error.encountered'),
        message: tryGetErrorMsg(err, t),
        icon: <Icon path={mdiClose} size={1} />,
        loading: false,
        autoClose: true,
      })
      cleanUp(false)
    } finally {
      setDisabled(false)
    }
  }

  return (
    <AccountView onSubmit={onRecovery}>
      <TextInput
        required
        label={t('account.label.email')}
        placeholder="user@example.invalid"
        type="email"
        w="100%"
        value={email}
        disabled={disabled}
        onChange={(event) => setEmail(event.currentTarget.value)}
      />
      <Captcha action="recovery" ref={captchaRef} onReadyChange={setReady} />
      <Anchor fz="xs" className={misc.alignSelfEnd} component={Link} to="/account/login">
        {t('account.anchor.login')}
      </Anchor>
      <Button disabled={disabled || !ready} fullWidth onClick={onRecovery}>
        {t('account.button.recovery')}
      </Button>
    </AccountView>
  )
}

export default Recovery
