import { Text } from '@mantine/core'
import { modals } from '@mantine/modals'
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'

// Only one router blocker, even when a modal is open on top of the current stage.
type Guard = { dirty: boolean; busy: boolean }
const Guards = createContext<Map<string, Guard> | null>(null)

function useDiscardPrompt() {
  const text = useBilingualText()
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

export function WorkspaceGuardProvider({ children }: { children: ReactNode }) {
  const [guards] = useState(() => new Map<string, Guard>())
  const shouldBlock = useCallback(() => guards.size > 0, [guards])
  const blocker = useBlocker(shouldBlock)
  const ask = useDiscardPrompt()
  useBeforeUnload(useCallback((event) => {
    if (shouldBlock()) { event.preventDefault(); event.returnValue = '' }
  }, [shouldBlock]))
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if ([...guards.values()].some((guard) => guard.busy)) blocker.reset()
    else ask(blocker.proceed, blocker.reset)
  }, [blocker, guards, ask])
  return <Guards.Provider value={guards}>{children}</Guards.Provider>
}

export function useWorkspaceGuard(dirty: boolean, busy: boolean) {
  const guards = useContext(Guards)
  const key = useId()
  const ask = useDiscardPrompt()
  useLayoutEffect(() => {
    if (dirty || busy) guards?.set(key, { dirty, busy })
    return () => { guards?.delete(key) }
  }, [guards, key, dirty, busy])
  // A save callback predates the busy render. Always suspend the live registration by stable editor id.
  const commit = (action: () => void) => {
    const active = guards?.get(key)
    guards?.delete(key)
    try { action() } finally { if (active) guards?.set(key, active) }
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
