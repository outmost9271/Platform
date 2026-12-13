import { BoxProps, Group, InputBase, Text, InputBaseProps, Stack } from '@mantine/core'
import { useLocalStorage } from '@mantine/hooks'
import { forwardRef, useState, useEffect, useImperativeHandle, useLayoutEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { CaptchaInstance } from '@Components/Captcha'
import { PowWorker } from '@Components/icon/PowWorker'
import { RetryNotice } from '@Components/ui/RetryNotice'
import workerScript from '@Utils/PowWorker'
import api, { HashPowChallenge } from '@Api'
import classes from '@Styles/HashPow.module.css'

export interface PowRequest {
  chall: string
  diff: number
}

export interface PowResult {
  nonce: string | null
  time: number
  rate: number
}

interface PowState {
  chall?: HashPowChallenge
  time: number
}

const lifetime = 4 * 60 * 1000
const empty: PowState = { time: 0 }
let pending: Promise<PowState> | undefined

// Share only the in-flight read across mounts, never a solved or consumed token.
function fetchChallenge() {
  pending ??= api.info.infoPowChallenge().then(({ data }) => {
    if (!data?.id || !data.challenge || !Number.isInteger(data.difficulty)) throw new Error('Invalid challenge')
    return { chall: data, time: Date.now() }
  }).finally(() => { pending = undefined })
  return pending
}

export function usePowChallenge() {
  const [data, setData] = useLocalStorage<PowState>({
    key: 'pow-chall', defaultValue: empty, getInitialValueInEffect: false,
  })
  const { id, challenge, difficulty } = data?.chall ?? {}
  const time = data?.time
  const [solved, setSolved] = useState<{ key: string; result: PowResult } | null>(null)
  const [error, setError] = useState(false)
  const [consumed, setConsumed] = useState(false)
  const key = `${id}:${challenge}:${difficulty}:${time}`

  useEffect(() => {
    if (consumed || error) return
    let active = true
    const fail = () => { if (active) setError(true) }
    const remaining = time + lifetime - Date.now()
    if (!id || !challenge || difficulty === undefined || !Number.isInteger(difficulty) ||
        !(remaining > 0 && remaining <= lifetime)) {
      void fetchChallenge().then((next) => { if (active) setData(next) }, fail)
      return () => { active = false }
    }

    const expiry = window.setTimeout(() => setData(empty), remaining)
    if (solved?.key === key) return () => window.clearTimeout(expiry)
    let worker: Worker | undefined
    try {
      worker = new Worker(workerScript)
      worker.onerror = fail
      worker.onmessageerror = fail
      worker.onmessage = (event: MessageEvent<PowResult>) => {
        if (!active) return
        worker?.terminate()
        if (!event.data?.nonce) fail()
        else setSolved({ key, result: event.data })
      }
      worker.postMessage({ chall: challenge, diff: difficulty } satisfies PowRequest)
    } catch {
      fail()
    }
    return () => {
      active = false
      window.clearTimeout(expiry)
      worker?.terminate()
    }
  }, [id, challenge, difficulty, time, key, consumed, error, solved])

  const result = !error && !consumed && solved?.key === key ? solved.result : null
  const retry = () => {
    setSolved(null)
    setError(false)
    setConsumed(false)
    setData(empty)
  }
  const getToken = async () => {
    if (!id || !result?.nonce || Date.now() >= time + lifetime) {
      if (result) retry()
      return { valid: false }
    }
    // The server consumes a correct answer even if the account operation fails.
    setConsumed(true)
    setData(empty)
    return { valid: true, token: `${id}:${result.nonce}` }
  }
  return { chall: data?.chall, result, error, mutate: retry, getToken, display: consumed ? solved?.result : result }
}

interface PowBoxProps extends BoxProps {
  nonce?: string | null
}

const PowBox = forwardRef<HTMLDivElement, PowBoxProps>((props, ref) => {
  const { nonce, ...rest } = props
  const [rand, setRand] = useState<string>('0e5cd7b6c765abbf')

  useEffect(() => {
    if (nonce) return

    const array = new Uint32Array(2)
    const interval = setInterval(() => {
      crypto.getRandomValues(array)
      setRand(array.reduce((acc, val) => acc + val.toString(16).padStart(8, '0'), ''))
    }, 76)
    return () => clearInterval(interval)
  }, [nonce])

  const done = !!nonce || undefined

  return (
    <Group
      {...rest}
      ref={ref}
      display="flex"
      wrap="nowrap"
      gap={0}
      justify="space-between"
      className={classes.container}
    >
      <PowWorker done={done} />
      <Text data-done={done} className={classes.text}>
        {nonce || rand}
      </Text>
    </Group>
  )
})

export const HashPow = forwardRef<CaptchaInstance, InputBaseProps & { onReadyChange?: (ready: boolean) => void }>(
  ({ onReadyChange, ...props }, ref) => {
    const { t } = useTranslation()
    const { result, error, mutate: retry, getToken, display } = usePowChallenge()
    useLayoutEffect(() => onReadyChange?.(!!result), [result, onReadyChange])
    useImperativeHandle(ref, () => ({ getToken, cleanUp: (success?: boolean) => { if (!success) retry() } }))

    if (error) {
      return (
        <Stack gap={0} w="100%">
          <Text size="sm" fw={500}>{t('account.label.captcha')}</Text>
          <RetryNotice retryLabel={t('common.button.retry')} onRetry={retry}>
            {t('account.notification.captcha.failed')}
          </RetryNotice>
        </Stack>
      )
    }
    return (
      <InputBase
        {...props}
        w="100%"
        required
        variant="unstyled"
        label={t('account.label.captcha')}
        description={display
          ? `${display.time / 1000}s @ ${display.rate.toFixed(2)} kH/s`
          : t('account.placeholder.computing')}
        component={PowBox}
        aria-busy={!display}
        nonce={display?.nonce}
      />
    )
  }
)
