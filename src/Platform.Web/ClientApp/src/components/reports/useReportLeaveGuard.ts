import { useCallback, useRef } from 'react'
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
        return !bypassing.current && (dirty || submitting) && changingEditor
      },
      [dirty, submitting]
    )
  )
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
  return { blocker, bypass }
}
