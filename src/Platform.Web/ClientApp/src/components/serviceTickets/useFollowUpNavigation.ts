import axios from 'axios'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import type { FollowUpLocation } from './serviceTicketsApi'
import { isTicketId } from './ticketFilters'
import { followUpReadFailure, type TicketUnavailableStatus } from './useTicketReads'

export type FollowUpFocus = { id: string; page: number; version: string; consume: () => boolean }

export function useFollowUpNavigation(url: string, enabled: boolean, active: boolean, setPage: (page: number) => void,
  onUnavailable: (status: TicketUnavailableStatus) => void) {
  const { state } = useLocation()
  const [params, setParams] = useSearchParams()
  const deepLink = params.get('followUpId')?.toLowerCase() ?? ''
  const [focused, setFocused] = useState<FollowUpFocus | null>(null)
  const [locateError, setLocateError] = useState<'missing' | 'failed' | null>(null)
  const request = useRef<AbortController | null>(null)
  const intent = useRef(0)
  const composer = useRef(Boolean(state?.focusTicketComposer) && !deepLink)
  const interrupt = useCallback(() => {
    request.current?.abort()
    request.current = null
    composer.current = false
    setFocused(null)
    return ++intent.current
  }, [])
  useLayoutEffect(() => () => {
    request.current?.abort()
    intent.current++
  }, [])
  useLayoutEffect(() => { if (!enabled) { request.current?.abort(); intent.current++ } }, [enabled])

  const locate = useCallback((id: string) => {
    const current = interrupt()
    setLocateError(null)
    if (!isTicketId(id)) return setLocateError('missing')
    const controller = new AbortController()
    request.current = controller
    void axios.get<FollowUpLocation>(`${url}/${id}`, { signal: controller.signal }).then(({ data }) => {
      if (current !== intent.current) return
      setPage(data.page)
      setFocused({ id, page: data.page, version: data.ticketVersion, consume: () => {
        if (current !== intent.current) return false
        intent.current++
        setFocused(null)
        return true
      } })
    }, (error) => {
      if (current !== intent.current || axios.isCancel(error)) return
      const status = followUpReadFailure(error)
      if (status) return onUnavailable(status)
      setLocateError(axios.isAxiosError(error) && error.response?.status === 404 ? 'missing' : 'failed')
    })
  }, [interrupt, onUnavailable, setPage, url])
  useLayoutEffect(() => {
    if (!enabled) return
    if (deepLink) locate(deepLink)
    else {
      if (request.current) interrupt()
      setLocateError(null)
    }
  }, [enabled, deepLink, locate, interrupt])

  const replace = (id?: string) => setParams(id ? { followUpId: id } : {}, { replace: true, state, preventScrollReset: true })
  const goToFollowUp = (id: string) => {
    if (deepLink === id) locate(id)
    else { interrupt(); replace(id) }
  }
  const changePage = (page: number) => {
    interrupt()
    setLocateError(null)
    setPage(page)
    if (deepLink) replace()
  }
  const focusComposer = useCallback(() => {
    const current = interrupt()
    window.requestAnimationFrame(() => {
      if (current === intent.current) document.getElementById('ticket-composer-heading')?.focus()
    })
  }, [interrupt])
  useEffect(() => {
    if (active && composer.current) focusComposer()
  }, [active, focusComposer])

  // A receipt still settles after a new user action, but its slow refresh no longer owns navigation.
  const afterSave = (kind: string | null, id: string | null) => {
    const current = interrupt()
    if (kind === 'ticket.reopen') composer.current = true
    if (kind === 'follow_up.delete' && deepLink === id) { setLocateError(null); replace() }
    return () => {
      if (intent.current !== current) return false
      if ((kind === 'follow_up.create' || kind === 'follow_up.update') && id) goToFollowUp(id)
      if (kind === 'follow_up.delete') document.getElementById('ticket-follow-up-heading')?.focus()
      return true
    }
  }
  return { focused, locateError, retry: () => locate(deepLink), changePage, goToFollowUp, focusComposer, interrupt, afterSave }
}
