import { Box, BoxProps, Text, useMantineColorScheme } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { Turnstile, TurnstileInstance } from '@marsidev/react-turnstile'
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HashPow } from '@Components/HashPow'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { useCaptchaConfig } from '@Hooks/useConfig'
import { CaptchaProvider } from '@Api'

interface CaptchaProps extends BoxProps {
  action: string
  onReadyChange?: (ready: boolean) => void
}

export interface CaptchaResult {
  valid: boolean
  token?: string | null
}

export interface CaptchaInstance {
  getToken: () => Promise<CaptchaResult>
  cleanUp?: (success?: boolean) => void
}

export const useCaptchaRef = () => {
  const { t } = useTranslation()
  const captchaRef = useRef<CaptchaInstance>(null)
  const [ready, setReady] = useState(false)
  const claimed = useRef(false)

  const getToken = async (): Promise<CaptchaResult> => {
    if (claimed.current || !captchaRef.current) return { valid: false }
    claimed.current = true
    const result = await captchaRef.current.getToken()
    if (!result.valid) {
      claimed.current = false
      showNotification({
        color: 'orange',
        title: t('account.notification.captcha.not_valid'),
        message: t('common.error.try_later'),
        loading: true,
      })
    }
    return result
  }

  const cleanUp = (success?: boolean) => {
    claimed.current = false
    captchaRef.current?.cleanUp?.(success)
  }

  return { captchaRef, ready, setReady, getToken, cleanUp } as const
}

export const Captcha = forwardRef<CaptchaInstance, CaptchaProps>(({ action, onReadyChange, ...others }, ref) => {
  const { t } = useTranslation()
  const { info, error, mutate } = useCaptchaConfig()
  const { colorScheme } = useMantineColorScheme()
  const type = error ? undefined : info?.type
  const backendRef = useRef<CaptchaInstance>(null)
  const turnstileRef = useRef<TurnstileInstance>(null)
  const [widget, setWidget] = useState<'waiting' | 'ready' | 'failed'>('waiting')
  const [retrying, setRetrying] = useState(false)
  const siteKey = info?.siteKey?.trim()
  const nonce = document.getElementById('nonce-container')?.getAttribute('data-nonce') ?? undefined

  useLayoutEffect(() => {
    if (type !== CaptchaProvider.HashPow) {
      onReadyChange?.(type === CaptchaProvider.None ||
        (type === CaptchaProvider.CloudflareTurnstile && !!siteKey && widget === 'ready'))
    }
  }, [type, siteKey, widget, onReadyChange])

  useImperativeHandle(ref, () => ({
    getToken: async () => {
      if (type === CaptchaProvider.None) return { valid: true }
      if (type === CaptchaProvider.HashPow) return backendRef.current?.getToken() ?? { valid: false }
      if (type !== CaptchaProvider.CloudflareTurnstile || !siteKey || widget !== 'ready') return { valid: false }
      try {
        const token = turnstileRef.current?.getResponse()
        if (token) return { valid: true, token }
      } catch {
        // The provider may have unloaded between its success callback and submission.
      }
      setWidget('failed')
      return { valid: false }
    },
    cleanUp: (success?: boolean) => {
      if (type === CaptchaProvider.HashPow) backendRef.current?.cleanUp?.(success && action !== 'recovery')
      if (type === CaptchaProvider.CloudflareTurnstile) {
        setWidget('waiting')
        try {
          turnstileRef.current?.reset()
        } catch {
          setWidget('failed')
        }
      }
    },
  }), [action, type, siteKey, widget])

  if (type === CaptchaProvider.None) return <Box {...others} />
  if (type === CaptchaProvider.HashPow) return <HashPow ref={backendRef} onReadyChange={onReadyChange} />
  if (!error && info === undefined) {
    return (
      <PendingRegion minHeight={0}>
        <Text size="sm" c="dimmed" ta="center">{t('account.notification.captcha.not_valid')}</Text>
      </PendingRegion>
    )
  }
  if (type !== CaptchaProvider.CloudflareTurnstile || !siteKey || widget === 'failed') {
    return (
      <RetryNotice retryLabel={t('common.button.retry')} loading={retrying} onRetry={async () => {
        if (widget === 'failed' && !error) {
          setWidget('waiting')
          return
        }
        setRetrying(true)
        try {
          await mutate()
        } finally {
          setRetrying(false)
        }
      }}>
        {t('account.notification.captcha.failed')}
      </RetryNotice>
    )
  }

  const scriptOptions = { nonce, onError: () => setWidget('failed') }
  return (
    <Box {...others} mih={65} aria-busy={widget === 'waiting'}>
      <Turnstile
        key={siteKey}
        ref={turnstileRef}
        siteKey={siteKey}
        options={{ theme: colorScheme, action }}
        scriptOptions={scriptOptions}
        onSuccess={() => setWidget('ready')}
        onExpire={() => setWidget('waiting')}
        onError={() => setWidget('failed')}
        onTimeout={() => setWidget('failed')}
      />
    </Box>
  )
})
