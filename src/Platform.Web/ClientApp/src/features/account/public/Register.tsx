import { Button, PasswordInput, TextInput } from '@mantine/core'
import { useInputState } from '@mantine/hooks'
import { showNotification, updateNotification } from '@mantine/notifications'
import { mdiCheck, mdiClose } from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { AccountLinkRecovery } from '../components/AccountLink'
import { AccountView, usePasswordConfig } from '../components/AccountView'
import { Captcha, useCaptchaRef } from '../components/Captcha'
import { StrengthPasswordInput } from '@Shared/ui/StrengthPasswordInput'
import { clearNavigationHistory } from '@App/navigation/navigationHistory'
import { defaultDestination } from '@App/navigation/publicNavigation'
import { encryptApiData } from '@Shared/api/Crypto'
import { tryGetClientError } from '@Shared/api/clientErrors'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { usePasswordConfirmation } from '../hooks/usePasswordConfirmation'
import api, { RegisterStatus } from '@Api'

const Register: FC = () => {
  const { password, setPassword, confirmationProps, validateConfirmation } = usePasswordConfirmation()
  const [uname, setUname] = useInputState('')
  const [email, setEmail] = useInputState('')
  const [disabled, setDisabled] = useState(false)
  const { config, loading, notice } = usePasswordConfig()

  const navigate = useNavigate()
  const { captchaRef, ready, setReady, getToken, cleanUp } = useCaptchaRef()

  const { t } = useTranslation()

  const RegisterStatusMap = new Map([
    [
      RegisterStatus.LoggedIn,
      {
        message: t('account.notification.register.logged_in'),
      },
    ],
    [
      RegisterStatus.AdminConfirmationRequired,
      {
        title: t('account.notification.register.request_sent.title'),
        message: t('account.notification.register.request_sent.message'),
      },
    ],
    [
      RegisterStatus.EmailConfirmationRequired,
      {
        title: t('common.email.sent.title'),
        message: t('common.email.sent.message'),
      },
    ],
    [undefined, undefined],
  ])

  usePageTitle(t('account.title.register'))

  const onRegister = async (event: React.SyntheticEvent) => {
    event.preventDefault()

    if (disabled || !config || !ready || !validateConfirmation()) return

    const { valid, token } = await getToken()

    if (!valid) return

    setDisabled(true)

    showNotification({
      color: 'orange',
      id: 'register-status',
      title: t('account.notification.captcha.request_sent.title'),
      message: t('account.notification.captcha.request_sent.message'),
      loading: true,
      autoClose: false,
    })

    try {
      const res = await api.account.accountRegister({
        userName: uname,
        password: await encryptApiData(t, password, config.apiPublicKey),
        email: email,
        challenge: token,
      })
      const data = RegisterStatusMap.get(res.data.data)
      if (data) {
        updateNotification({
          id: 'register-status',
          color: 'teal',
          title: data.title,
          message: data.message,
          icon: <Icon path={mdiCheck} size={1} />,
          loading: false,
          autoClose: true,
        })
        cleanUp(true)

        if (res.data.data === RegisterStatus.LoggedIn) {
          clearNavigationHistory()
          // Registration established a new cookie. Start with a fresh profile, not the old login cache.
          window.location.replace(defaultDestination.link)
        } else if (res.data.data === RegisterStatus.EmailConfirmationRequired)
          navigate('/account/pending', { state: { email } })
        else navigate('/account/login')
      } else throw new Error(t('common.error.unknown'))
    } catch (err: any) {
      const { title, message } = tryGetClientError(err, t)

      updateNotification({
        id: 'register-status',
        color: 'red',
        title,
        message,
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
    <AccountView
      title={t('account.title.register')}
      titleAction={<AccountLinkRecovery inline />}
      onSubmit={onRegister}
    >
      <TextInput
        required
        label={t('account.label.email')}
        type="email"
        placeholder="user@example.invalid"
        w="100%"
        value={email}
        disabled={disabled}
        onChange={(event) => setEmail(event.currentTarget.value)}
      />
      <TextInput
        required
        label={t('account.label.username')}
        type="text"
        placeholder="user"
        w="100%"
        value={uname}
        disabled={disabled}
        onChange={(event) => setUname(event.currentTarget.value)}
      />
      <StrengthPasswordInput value={password} onChange={setPassword} disabled={disabled} />
      <PasswordInput {...confirmationProps} disabled={disabled} w="100%" />
      <Captcha action="register" ref={captchaRef} onReadyChange={setReady} />
      {notice}
      <Button type="submit" fullWidth disabled={disabled || !config || !ready} loading={loading}>
        {t('account.button.register')}
      </Button>
    </AccountView>
  )
}

export default Register
