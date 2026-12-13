import { useLayoutEffect, useRef } from 'react'

/** Preserve only non-sensitive presentation until the modal has finished leaving.
 * Do not use the snapshot for requests, permissions, submission or draft ownership. */
export function useExitSnapshot<T>(opened: boolean, value: T) {
  const last = useRef<{ value: T } | null>(null)
  const open = useRef(opened)
  useLayoutEffect(() => {
    open.current = opened
    if (opened) last.current = { value }
  }, [opened, value])
  const onExitTransitionEnd = () => {
    if (!open.current) last.current = null
  }
  return { display: !opened && last.current ? last.current.value : value, onExitTransitionEnd }
}
