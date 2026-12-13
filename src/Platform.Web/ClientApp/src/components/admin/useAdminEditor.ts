import { useRef, useState } from 'react'

interface EditorSession<T> {
  id: number
  value: T
  opened: boolean
}

/** A fresh form per opening; a previous transition must never dispose of the next form. */
export function useAdminEditor<T>() {
  const sequence = useRef(0)
  const [session, setSession] = useState<EditorSession<T>>()
  const open = (value: T) => setSession({ id: ++sequence.current, value, opened: true })
  const modal = session && {
    id: session.id,
    value: session.value,
    props: {
      opened: session.opened,
      onClose: () => setSession((current) => current === session ? { ...session, opened: false } : current),
      onExitTransitionEnd: () => setSession((current) => current?.id === session.id && !current.opened ? undefined : current),
    },
  }
  return { open, modal, discard: () => setSession(undefined) }
}

export interface EditorModalProps {
  opened: boolean
  onClose: () => void
  onExitTransitionEnd: () => void
}

/** The form and immediate role grants are separate writes, but share one dismissal lock. */
export function useEditorLock(opened: boolean, onClose: () => void) {
  const lock = useRef<'form' | 'roles' | 'closing' | null>(null)
  const [writing, setWriting] = useState<'form' | 'roles' | null>(null)
  const beginSave = () => {
    if (!opened || lock.current) return false
    lock.current = 'form'
    setWriting('form')
    return true
  }
  const unlock = () => {
    lock.current = null
    setWriting(null)
  }
  const onRolesBusy = (busy: boolean) => {
    if (busy && (!opened || lock.current)) return false
    lock.current = busy ? 'roles' : null
    setWriting(busy ? 'roles' : null)
    return true
  }
  const requestClose = () => {
    if (!opened || lock.current) return
    lock.current = 'closing'
    onClose()
  }
  return { busy: !!writing, saving: writing === 'form', requestClose, beginSave, unlock, onRolesBusy }
}
