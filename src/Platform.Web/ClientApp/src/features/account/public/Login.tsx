import { Button, PasswordInput, Stack, Text, TextInput } from '@mantine/core'
import { useInputState } from '@mantine/hooks'
import { notifications, showNotification } from '@mantine/notifications'
import { mdiCheck, mdiClose, mdiFingerprint, mdiLockReset } from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { AccountView, usePasswordConfig } from '../components/AccountView'
import { Captcha, useCaptchaRef } from '../components/Captcha'
import { clearNavigationHistory } from '@App/navigation/navigationHistory'
import { isShowcaseDestination, loginDestination } from '@App/navigation/loginRedirect'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { encryptApiData } from '@Shared/api/Crypto'
import { loginWithPasskey, showPasskeyError, supportsPasskeys } from '../api/Passkey'
import { tryGetClientError } from '@Shared/api/clientErrors'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { useUser } from '@App/session/useUser'
import api from '@Api'
import misc from '@Shared/styles/Misc.module.css'

type LoginMethod = 'password' | 'passkey' | 'retry'

const Login: FC = () => {
  const params = useSearchParams()[0]
  const location = useLocation()
  const confirmation = location.state?.mailConfirmation
  const navigate = useNavigate()
  const { t } = useTranslation()
  usePageTitle(t('account.title.login'))

  const [pwd, setPwd] = useInputState('')
  const [uname, setUname] = useInputState('')
  const { captchaRef, ready, setReady, getToken, cleanUp } = useCaptchaRef()
  const { status, verifySession } = useUser()
  const { config, loading, notice } = usePasswordConfig()
  const operation = useRef<AbortController | null>(null)
  const [method, setMethod] = useState<LoginMethod | null>(null)
  const [retry, setRetry] = useState(false)
  const disabled = method !== null

  useLayoutEffect(() => {
    // Activity can disconnect effects without discarding the form. Unlock an
    // interrupted attempt on resume, never navigate on a late completion.
    if (operation.current?.signal.aborted) {
      operation.current = null
      if (method === 'password') cleanUp(false)
      setMethod(null)
    }
    return () => {
      operation.current?.abort()
      notifications.hide('login-status')
    }
  }, [location.key])

  const login = async (action: LoginMethod) => {
    if (operation.current) return
    if (action === 'password') {
      if (!ready || !config) return
      if (uname.length === 0 || pwd.length < 6) {
        showNotification({
          color: 'red',
          title: t('account.notification.login.invalid'),
          message: t('common.error.check_input'),
          icon: <Icon path={mdiClose} size={1} />,
        })
        return
      }
    }

    const controller = new AbortController()
    const { signal } = controller
    operation.current = controller
    setMethod(action)
    if (action !== 'retry') setRetry(false)
    try {
      if (action === 'password' && config) {
        const { valid, token } = await getToken()
        if (signal.aborted) return
        if (!valid) {
          operation.current = null
          setMethod(null)
          return
        }
        showNotification({
          color: 'orange',
          id: 'login-status',
          title: t('account.notification.captcha.request_sent.title'),
          message: t('account.notification.captcha.request_sent.message'),
          loading: true,
          autoClose: false,
        })
        await api.account.accountLogIn({
          userName: uname,
          password: await encryptApiData(t, pwd, config.apiPublicKey),
          challenge: token,
        }, { signal })
      } else if (action === 'passkey') {
        await loginWithPasskey(signal)
      }
    } catch (err) {
      if (signal.aborted) return
      operation.current = null
      setMethod(null)
      if (action === 'passkey') showPasskeyError(err, t)
      else {
        notifications.hide('login-status')
        const { title, message } = tryGetClientError(err, t)
        showNotification({ color: 'red', title, message, icon: <Icon path={mdiClose} size={1} /> })
        cleanUp(false)
      }
      return
    }

    if (signal.aborted) return
    if (action !== 'retry') {
      setPwd('')
      clearNavigationHistory()
    }
    const profile = await verifySession().catch(() => undefined)
    if (signal.aborted) return
    notifications.hide('login-status')
    if (action === 'password') cleanUp(Boolean(profile?.userId))
    if (!profile?.userId) {
      operation.current = null
      setMethod(null)
      setRetry(true)
      return
    }
    showNotification({
      color: 'teal',
      title: t('account.notification.login.success.title'),
      message: t('account.notification.login.success.message'),
      icon: <Icon path={mdiCheck} size={1} />,
    })
    if (typeof confirmation === 'string' && confirmation.startsWith('?')) {
      navigate({ pathname: '/account/confirm', search: confirmation }, { replace: true })
      return
    }
    const target = loginDestination(params.get('from'))
    if (isShowcaseDestination(target)) window.location.replace(target)
    else navigate(target, { replace: true })
  }

  return (
    <AccountView
      title={t('account.title.login')}
      withBrandLink={status === 'authenticated' && !disabled && !retry}
      onSubmit={(event) => {
        event.preventDefault()
        return login('password')
      }}
    >
      <TextInput
        required
        label={t('account.label.username_or_email')}
        placeholder="user"
        type="text"
        w="100%"
        value={uname}
        disabled={disabled}
        onChange={(event) => setUname(event.currentTarget.value)}
      />
      <Stack w="100%" gap={8}>
        <PasswordInput
          required
          label={t('account.label.password')}
          id="your-password"
          placeholder="P4ssW@rd"
          w="100%"
          value={pwd}
          disabled={disabled}
          onChange={(event) => setPwd(event.currentTarget.value)}
        />
        <Button
          component={Link}
          to="/account/recovery"
          className={misc.alignSelfEnd}
          variant="light"
          size="xs"
          leftSection={<Icon path={mdiLockReset} size={0.75} aria-hidden />}
        >
          {t('account.anchor.recovery')}
        </Button>
      </Stack>
      <Captcha action="login" ref={captchaRef} onReadyChange={setReady} />
      {notice}
      {retry && (
        <RetryNotice retryLabel={t('common.button.retry')} loading={method === 'retry'} onRetry={() => void login('retry')}>
          {t('account.notification.login.session_failed')}
        </RetryNotice>
      )}
      <Button fullWidth disabled={disabled || !config || !ready} loading={loading} type="submit" formNoValidate>
        {t('account.button.login')}
      </Button>
      <Button
        fullWidth
        variant="default"
        leftSection={<Icon path={mdiFingerprint} size={0.85} aria-hidden />}
        type="button"
        disabled={disabled || !supportsPasskeys()}
        loading={method === 'passkey'}
        onClick={() => void login('passkey')}
      >
        {t('account.passkey.login')}
      </Button>
      {!supportsPasskeys() && (
        <Text size="xs" c="dimmed">
          {t('account.passkey.unsupported')}
        </Text>
      )}
    </AccountView>
  )
}

export default Login
