import { type CSSProperties, type ReactNode, useEffect, useState } from 'react'

/** Feedback may wait for a slow read. Locks, errors and successful results never wait. */
export function useDelayedFlag(pending: boolean, delay = 140) {
  const [visible, setVisible] = useState(false)
  if (!pending && visible) setVisible(false)
  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(() => setVisible(true), delay)
    return () => window.clearTimeout(timer)
  }, [pending, delay])
  return pending && visible
}

/** Mount only while the region has no confirmed result. Reserve space from the first frame. */
export function PendingRegion({ minHeight, children }: { minHeight: CSSProperties['minHeight']; children: ReactNode }) {
  const visible = useDelayedFlag(true)
  return (
    <div aria-busy="true" style={{ minHeight, width: '100%' }}>
      {visible ? children : null}
    </div>
  )
}
