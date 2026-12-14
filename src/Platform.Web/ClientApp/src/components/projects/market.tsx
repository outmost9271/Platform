import { Alert, Center, Loader, Text } from '@mantine/core'
import { modals } from '@mantine/modals'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { useLanguage } from '@Utils/I18n'
import { isForbiddenError, isUnauthorizedError } from './projectApi'

export function useMarketText() {
  const { locale } = useLanguage()
  return useCallback((zh: string, en: string) => locale === 'zh' ? zh : en, [locale])
}

export function MarketPending() {
  return <PendingRegion minHeight={140}><Center h={140}><Loader /></Center></PendingRegion>
}

export function ReadError({ error, retry, loading }: { error: unknown; retry: () => void; loading?: boolean }) {
  const text = useMarketText()
  if (isForbiddenError(error) || isUnauthorizedError(error)) {
    return <Alert color="orange">{text('登录已失效或没有访问权限，请重新登录或联系管理员。', 'Sign in again or ask your administrator for access.')}</Alert>
  }
  return <RetryNotice onRetry={retry} loading={loading} retryLabel={text('重试', 'Retry')}>
    {text('暂时无法读取数据，请重试。', 'Unable to load data. Please try again.')}
  </RetryNotice>
}

// Only one router blocker, even when a modal is open on top of the current stage.
type Guard = { dirty: boolean; busy: boolean }
const Guards = createContext<Set<Guard> | null>(null)

function useDiscardPrompt() {
  const text = useMarketText()
  const prompt = useRef<string | null>(null)
  useEffect(() => () => { if (prompt.current) modals.close(prompt.current) }, [])
  return (leave: () => void, stay?: () => void) => {
    if (prompt.current) return
    let confirmed = false
    prompt.current = modals.openConfirmModal({
      title: text('放弃未保存的修改？', 'Discard unsaved changes?'),
      children: <Text size="sm">{text('离开后，本次未保存的内容将丢失。', 'Unsaved edits will be lost.')}</Text>,
      labels: { cancel: text('继续编辑', 'Keep editing'), confirm: text('放弃修改', 'Discard changes') },
      confirmProps: { color: 'red' }, cancelProps: { 'data-autofocus': true },
      onConfirm: () => { confirmed = true; leave() },
      onClose: () => { prompt.current = null; if (!confirmed) stay?.() },
    })
  }
}

export function MarketGuardProvider({ children }: { children: ReactNode }) {
  const guards = useRef(new Set<Guard>()).current
  const shouldBlock = useCallback(() => guards.size > 0, [guards])
  const blocker = useBlocker(shouldBlock)
  const ask = useDiscardPrompt()
  useBeforeUnload(useCallback((event) => {
    if (shouldBlock()) { event.preventDefault(); event.returnValue = '' }
  }, [shouldBlock]))
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if ([...guards].some((guard) => guard.busy)) blocker.reset()
    else ask(blocker.proceed, blocker.reset)
  }, [blocker, guards, ask])
  return <Guards.Provider value={guards}>{children}</Guards.Provider>
}

export function useMarketGuard(dirty: boolean, busy: boolean) {
  const guards = useContext(Guards)
  const guard = useRef<Guard>({ dirty, busy }).current
  const ask = useDiscardPrompt()
  useLayoutEffect(() => {
    guard.dirty = dirty
    guard.busy = busy
    if (dirty || busy) guards?.add(guard)
    return () => { guards?.delete(guard) }
  }, [guards, guard, dirty, busy])
  // Router tests blockers synchronously. Skip just this editor for the accepted transition.
  const commit = (action: () => void) => {
    const active = guards?.delete(guard)
    try { action() } finally { if (active) guards?.add(guard) }
  }
  return {
    commit,
    confirmLeave: (action: () => void) => {
      if (busy) return
      if (dirty) ask(() => commit(action))
      else commit(action)
    },
  }
}
