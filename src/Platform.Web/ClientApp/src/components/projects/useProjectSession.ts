import { useCallback, useMemo, useRef } from 'react'
import { useLocation } from 'react-router'
import { useSWRConfig } from 'swr'
import { isProjectUnavailable } from './projectApi'

export function projectEditorScope(params: URLSearchParams) {
  const tab = params.get('tab') ?? 'stage'
  return JSON.stringify([params.get('project'), params.get('mode'), tab, tab === 'quote' ? params.get('edit') : null])
}

/** A hidden desktop keeps its DOM but disconnects effects and refs. Only a real departure
 * or a different route/user invalidates the original callbacks, not a width change. */
export function useProjectSession(userId: string, url: string) {
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  const scope = projectEditorScope(params)
  const revision = params.get('rev')
  const session = useMemo(() => ({ userId, url, scope, revision }), [userId, url, scope, revision])
  const { cache } = useSWRConfig()
  const view = useRef<{ root: HTMLElement; session: typeof session } | null>(null)
  const bind = useCallback((root: HTMLElement | null) => {
    if (root) view.current = { root, session }
  }, [session])

  const isCurrent = (version: number) => {
    const active = view.current
    if (!active?.root.isConnected || active.session !== session) return false
    const cached = cache.get(url)
    const latest = cached?.data as { version: number } | undefined
    return !isProjectUnavailable(cached?.error) && (!latest || latest.version <= version)
  }
  return { bind, isCurrent }
}
