import { useLayoutEffect, useRef } from 'react'

const endTolerance = 2

function readScrollport(list: HTMLElement | null, body: HTMLElement) {
  const scrollable = (element: HTMLElement) => getComputedStyle(element).overflowY === 'auto'
  const element = list && scrollable(list) ? list : scrollable(body) ? body : null
  return {
    element,
    height: element?.clientHeight ?? 0,
    width: element?.clientWidth ?? 0,
    extent: element?.scrollHeight ?? 0,
  }
}

function sameScrollport(a: ReturnType<typeof readScrollport>, b: ReturnType<typeof readScrollport>) {
  return a.element === b.element && a.height === b.height && a.width === b.width
}

export function useComposerScrollEnd(hasFollowUps: boolean) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  useLayoutEffect(() => {
    const body = bodyRef.current
    const list = listRef.current
    if (!body) return

    let previous = readScrollport(list, body)
    let keepEnd = false
    let settleTimer = 0

    const restoreEnd = () => {
      previous = readScrollport(list, body)
      if (keepEnd && previous.element) previous.element.scrollTop = previous.extent
    }

    const trackScroll = (event: Event) => {
      const next = readScrollport(list, body)
      // Ignore native clamping during a resize, not an actual change of reading position.
      if (!next.element || next.element !== event.currentTarget || !sameScrollport(previous, next)) return
      previous = next
      const remaining = next.extent - next.height
      if (remaining > endTolerance) keepEnd = remaining - next.element.scrollTop <= endTolerance
      if (!keepEnd && settleTimer) {
        window.clearTimeout(settleTimer)
        settleTimer = 0
      }
    }

    const trackResize = () => {
      const next = readScrollport(list, body)
      if (
        next.element &&
        next.element === previous.element &&
        next.width === previous.width &&
        next.height < previous.height
      ) {
        const oldEnd = next.extent - previous.height
        // Shrinking a scrollport normally keeps its old offset even if a scroll event has not fired yet.
        if (oldEnd > endTolerance) keepEnd = Math.abs(oldEnd - next.element.scrollTop) <= endTolerance
      }
      if (!sameScrollport(previous, next) || previous.extent !== next.extent) restoreEnd()
      if (!keepEnd) return

      // Recheck after the enclosing panel has adjusted to the new viewport or scrollport.
      window.clearTimeout(settleTimer)
      const restoredTop = previous.element?.scrollTop
      settleTimer = window.setTimeout(() => {
        // A scroll event can still be queued when the timeout fires.
        const current = readScrollport(list, body)
        if (current.element && sameScrollport(previous, current) && current.extent === previous.extent &&
          restoredTop !== undefined && current.element.scrollTop < restoredTop - endTolerance) keepEnd = false
        restoreEnd()
        settleTimer = 0
      }, 40)
    }
    const observer = new ResizeObserver(trackResize)
    observer.observe(body)
    if (list) observer.observe(list)
    window.addEventListener('resize', trackResize)
    body.addEventListener('scroll', trackScroll, { passive: true })
    list?.addEventListener('scroll', trackScroll, { passive: true })
    return () => {
      window.clearTimeout(settleTimer)
      observer.disconnect()
      window.removeEventListener('resize', trackResize)
      body.removeEventListener('scroll', trackScroll)
      list?.removeEventListener('scroll', trackScroll)
    }
  }, [hasFollowUps])

  return { bodyRef, listRef }
}
