import axios from 'axios'
import { useCallback, useEffect, useRef, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { loadModule } from '@Utils/ModuleApi'
import { type FollowUpDates, type LifecycleHistory, loadFollowUps, loadProblemLevels, loadTicketDetails, ticketsUrl } from './serviceTicketsApi'
import { useTicketBusinessDay } from './useTicketBusinessDay'

export type TicketUnavailableStatus = 401 | 403 | 404

function ticketReadFailure(error: unknown): TicketUnavailableStatus | undefined {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined
  return status === 401 || status === 403 || status === 404 ? status : undefined
}

// A missing individual follow-up does not invalidate the entire ticket.
export function followUpReadFailure(error: unknown): TicketUnavailableStatus | undefined {
  const status = ticketReadFailure(error)
  if (status !== 404) return status
  return axios.isAxiosError(error) && error.response?.data?.code === 'ticket_not_found' ? 404 : undefined
}

// Keep string keys under the existing memory-only, logout and ticket invalidation prefixes.
// The owner suffix belongs to the cache key only, not the request URL.
function useTicketRead<T>(owner: string, url: string | null, load: (url: string) => Promise<T>) {
  const { cache } = useSWRConfig()
  const key = url && `${url}#${owner}`
  const query = useSWR<T>(key, url ? () => load(url) : null, { keepPreviousData: false, shouldRetryOnError: false })
  const reload = async () => {
    if (!key) return
    const result = await query.mutate()
    // SWR can resolve a failed revalidation with the cached value. It isn't a fresh comparison baseline.
    return cache.get(key)?.error ? undefined : result
  }
  return { query, reload }
}

export function useTicketReads(owner: string, url: string, stopped: boolean) {
  const { mutate: mutateCache } = useSWRConfig()
  const [page, setPage] = useState(1)
  const [historyPage, setHistoryPage] = useState(1)
  const [historyOpen, setHistoryOpen] = useState(false)
  const { query: detail, reload: reloadDetail } = useTicketRead(owner, stopped ? null : url, loadTicketDetails)
  const enabled = !stopped && Boolean(detail.data) && !ticketReadFailure(detail.error)
  const { query: dates } = useTicketRead(owner, enabled ? `${url}/follow-ups/dates` : null, loadModule<FollowUpDates>)
  const { query: followUps } = useTicketRead(owner, enabled ? `${url}/follow-ups?page=${page}` : null, loadFollowUps)
  const { query: history } = useTicketRead(owner, enabled && historyOpen ? `${url}/history?page=${historyPage}` : null, loadModule<LifecycleHistory>)
  const levels = useSWR(enabled ? `${ticketsUrl}/options/problem-levels` : null, loadProblemLevels)
  const unavailable: TicketUnavailableStatus | undefined = ticketReadFailure(detail.error) ?? ticketReadFailure(dates.error) ?? ticketReadFailure(followUps.error) ??
    ticketReadFailure(history.error) ?? (ticketReadFailure(levels.error) === 401 ? 401 : undefined)
  const recheckDetails = useCallback(() => { void detail.mutate().catch(() => {}) }, [detail.mutate])
  useTicketBusinessDay(recheckDetails)

  const [refreshFailed, setRefreshFailed] = useState(false)
  const refresh = async () => {
    setRefreshFailed(false)
    const results = await Promise.allSettled([reloadDetail(), dates.mutate(), followUps.mutate(),
      mutateCache((key) => typeof key === 'string' && (key.startsWith(`${ticketsUrl}?`) || key.startsWith(`${url}/history?`)))])
    if (results.some((result) => result.status === 'rejected')) setRefreshFailed(true)
    return results[0].status === 'fulfilled' ? results[0].value : undefined
  }
  const checking = detail.isValidating || dates.isValidating || followUps.isValidating || history.isValidating
  const version = detail.data?.ticket.version
  const datesVersion = dates.data?.ticketVersion
  const listVersion = followUps.data?.ticketVersion
  const historyVersion = history.data?.ticketVersion
  const checked = useRef<string | null>(null)
  useEffect(() => {
    if (!enabled || unavailable || checking) return
    // The server clamps out-of-range pages. Change the polling key as well as the footer.
    if (followUps.data && !followUps.error && followUps.data.page !== page) {
      setPage(followUps.data.page)
      return
    }
    if (history.data && !history.error && history.data.page !== historyPage) {
      setHistoryPage(history.data.page)
      return
    }
    const mismatched = (datesVersion && datesVersion !== version) || (listVersion && listVersion !== version)
    const historyMismatch = historyVersion && historyVersion !== version
    if (!mismatched && !historyMismatch) {
      checked.current = null
      return
    }
    // A failed repair or a persistently inconsistent replica must not start a request loop.
    const signature = [page, version, datesVersion, listVersion, historyVersion, historyPage].join(':')
    if (checked.current === signature) return
    checked.current = signature
    if (mismatched) void Promise.allSettled([detail.mutate(), dates.mutate(), followUps.mutate()])
    else recheckDetails()
    if (historyMismatch) void history.mutate().catch(() => {})
  }, [enabled, unavailable, checking, page, historyPage, version, datesVersion, listVersion, historyVersion,
    followUps.data, followUps.error, history.data, history.error, detail.mutate, dates.mutate, followUps.mutate, history.mutate, recheckDetails])

  return { detail, dates, followUps, levels: levels.data, setPage, unavailable, reloadDetail, refresh, refreshFailed,
    history: { data: history.data, error: history.error, refresh: history.mutate, open: historyOpen, setOpen: setHistoryOpen, setPage: setHistoryPage } }
}
