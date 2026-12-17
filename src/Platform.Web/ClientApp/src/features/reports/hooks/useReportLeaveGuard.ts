import { useCallback, useLayoutEffect, useRef } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router'

export function useReportLeaveGuard(dirty: boolean, submitting: boolean) {
  const bypassing = useRef(false)
  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }) => {
        const changingEditor =
          currentLocation.pathname !== nextLocation.pathname ||
          new URLSearchParams(currentLocation.search).get('compose') !==
            new URLSearchParams(nextLocation.search).get('compose')
        const changingSection =
          new URLSearchParams(currentLocation.search).get('section') !==
          new URLSearchParams(nextLocation.search).get('section')
        return !bypassing.current && (dirty || submitting) && (changingEditor || changingSection)
      },
      [dirty, submitting]
    )
  )
  // Back/forward can arrive after the request started. Settle that navigation, not the one at submit time.
  const currentBlocker = useRef<typeof blocker | null>(null)
  useLayoutEffect(() => {
    currentBlocker.current = blocker
    return () => { currentBlocker.current = null }
  }, [blocker])
  const settleSave = (saved: boolean) => {
    const navigation = currentBlocker.current
    if (navigation?.state !== 'blocked') return
    if (saved) navigation.proceed()
    else navigation.reset()
  }
  useBeforeUnload(
    useCallback(
      (event) => {
        if (dirty || submitting) {
          event.preventDefault()
          event.returnValue = ''
        }
      },
      [dirty, submitting]
    )
  )
  const bypass = (action: () => void) => {
    bypassing.current = true
    try {
      action()
    } finally {
      queueMicrotask(() => {
        bypassing.current = false
      })
    }
  }
  return { blocker, bypass, settleSave }
}
