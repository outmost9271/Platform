import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { useLocation } from 'react-router'

// Only the opaque entry key travels through router state. Never persist searches or a return URL.
const entries = new Map<string, { path: string; page: number; filters: unknown; top: number }>()

export function clearListReturns() {
  entries.clear()
}

/** Back restores the original entry; the detail's return link forwards its listKey. */
export function useListReturn<T>(defaults: T, pageSize: number) {
  const { key, pathname, state } = useLocation()
  const path = pathname.replace(/\/+$/, '').toLowerCase()
  const [saved] = useState(() => {
    const entry = entries.get(key) ?? entries.get(state?.listKey)
    return entry?.path === path ? entry : undefined
  })
  const [page, setPage] = useState(saved?.page ?? 1)
  const [ready, setReady] = useState(false)
  const restored = useRef(false)
  // Creating a project or converting a lead can navigate without a link click.
  const remember = (filters: T) => {
    entries.delete(key)
    entries.set(key, { path, page, filters, top: window.scrollY })
    if (entries.size > 40) entries.delete(entries.keys().next().value!)
    return { listKey: key }
  }
  const detailLink = (filters: T) => ({
    state: { listKey: key },
    onClick: (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      remember(filters)
    },
  })

  // An old cached total must neither reject a newly available page nor consume the scroll restoration.
  const onPageLoaded = ({ total }: { total: number }) => {
    const lastPage = Math.max(1, Math.ceil(total / pageSize))
    if (page > lastPage) setPage(lastPage)
    else if (saved) setReady(true)
  }
  useLayoutEffect(() => {
    if (!saved || !ready || restored.current) return
    const frame = requestAnimationFrame(() => {
      restored.current = true
      window.scrollTo({ top: saved.top, behavior: 'instant' })
    })
    return () => cancelAnimationFrame(frame)
  }, [saved, ready])

  return { initial: saved ? (saved.filters as T) : defaults, page, setPage, detailLink, remember, onPageLoaded }
}
