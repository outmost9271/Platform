import { useLayoutEffect, useRef, useState } from 'react'

/** Preserve only non-sensitive presentation until the modal has finished leaving.
 * Do not use the snapshot for requests, permissions, submission or draft ownership. */
export function useExitSnapshot<T>(opened: boolean, value: T) {
  const last = useRef<{ value: T } | null>(null)
  const [exiting, setExiting] = useState<{ value: T } | null>(null)
  useLayoutEffect(() => {
    if (opened) {
      last.current = { value }
    } else if (last.current) {
      // Transfer the last committed presentation before the exit can be painted.
      setExiting(last.current)
      last.current = null
    }
  }, [opened, value])
  const onExitTransitionEnd = () => setExiting((current) => current === exiting ? null : current)
  return { display: !opened && exiting ? exiting.value : value, onExitTransitionEnd }
}
