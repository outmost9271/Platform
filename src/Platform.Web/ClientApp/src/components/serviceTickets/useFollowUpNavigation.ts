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
  const target = enabled && isTicketId(deepLink) ? deepLink : null
  const [result, setResult] = useState<FollowUpFocus | { id: string; error: 'missing' | 'failed' } | null>(null)
  if (result && result.id !== target) setResult(null)
  const focused = result && 'consume' in result ? result : null
  const locateError = enabled && deepLink && !target ? 'missing' : result && 'error' in result ? result.error : null
  const request = useRef<AbortController | null>(null)
  const intent = useRef(0)
  const composer = useRef(Boolean(state?.focusTicketComposer) && !deepLink)
  const interrupt = useCallback(() => {
    request.current?.abort()
    request.current = null
    composer.current = false
    return ++intent.current
  }, [])
  useLayoutEffect(() => () => {
    request.current?.abort()
    intent.current++
  }, [])
  useLayoutEffect(() => { if (!enabled) { request.current?.abort(); intent.current++ } }, [enabled])

  const locate = useCallback(() => {
    const current = interrupt()
    const id = target
    if (!id) return
    const controller = new AbortController()
    request.current = controller
    void axios.get<FollowUpLocation>(`${url}/${id}`, { signal: controller.signal }).then(({ data }) => {
      if (current !== intent.current) return
      setPage(data.page)
      setResult({ id, page: data.page, version: data.ticketVersion, consume: () => {
        // Consuming the intent once also prevents later list refreshes from stealing focus.
        if (current !== intent.current) return false
        intent.current++
        return true
      } })
    }, (error) => {
      if (current !== intent.current || axios.isCancel(error)) return
      const status = followUpReadFailure(error)
      if (status) return onUnavailable(status)
      setResult({ id, error: axios.isAxiosError(error) && error.response?.status === 404 ? 'missing' : 'failed' })
    })
  }, [interrupt, onUnavailable, setPage, target, url])
  useLayoutEffect(() => {
    if (!enabled) return
    if (deepLink) locate()
    else if (request.current) interrupt()
  }, [enabled, deepLink, locate, interrupt])

  const replace = (id?: string) => setParams(id ? { followUpId: id } : {}, { replace: true, state, preventScrollReset: true })
  const retry = () => { setResult(null); locate() }
  const goToFollowUp = (id: string) => {
    if (deepLink === id) retry()
    else { interrupt(); replace(id) }
  }
  const changePage = (page: number) => {
    interrupt()
    setResult(null)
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
    if (kind === 'follow_up.delete' && deepLink === id) { setResult(null); replace() }
    return () => {
      if (intent.current !== current) return false
      if ((kind === 'follow_up.create' || kind === 'follow_up.update') && id) goToFollowUp(id)
      if (kind === 'follow_up.delete') document.getElementById('ticket-follow-up-heading')?.focus()
      return true
    }
  }
  return { focused, locateError, retry, changePage, goToFollowUp, focusComposer, interrupt, afterSave }
}
