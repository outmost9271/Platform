import axios from 'axios'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { getApiErrorMessage, isForbiddenError, isUnauthorizedError } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { salesOrderDepartment, startSync, syncUrl, type RunPage, type SyncMode, type SyncScope } from '../api/directorySync'
import { useAdminReadOptions } from './useAdminReadOptions'

function useSyncOptions(onDenied: () => void) {
  return {
    ...useAdminReadOptions(onDenied),
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    dedupingInterval: 0,
  }
}

// A new URL already fetches on mount. For the same URL, coalesce ticks while a slow read is in flight.
export function useSyncPage<T>(url: string | null, revision: number, onDenied: () => void) {
  const query = useSWR<T>(url, loadModule<T>, useSyncOptions(onDenied))
  const { isValidating, mutate } = query
  const seen = useRef({ url, revision })
  useEffect(() => {
    if (seen.current.url === url && seen.current.revision !== revision && url) {
      if (isValidating) return
      void mutate()
    }
    seen.current = { url, revision }
  }, [url, revision, isValidating, mutate])
  return query
}

function availableScopes(data?: RunPage) {
  const scopes: SyncScope[] = ['directory']
  if (data?.organizationEnabled === true) scopes.push('organization')
  const owners = data?.projectOwners
  if (data?.configured && data.projectsEnabled === true && owners && owners.length > 0 && owners.length === data.projectOwnerCount
    && owners.every(({ id, name }) => id.trim() && name.trim())
    && new Set(owners.map(({ id }) => id.trim())).size === owners.length) {
    scopes.push('projects')
  }
  if (data?.salesOrdersEnabled === true && data.salesOrderDepartment === salesOrderDepartment) {
    if (!data.configured) return ['sales-orders'] as SyncScope[]
    scopes.push('sales-orders')
  }
  return scopes
}

const latestUrl = `${syncUrl}?page=1`

function syncState(data: RunPage | undefined, scope: SyncScope) {
  const scopes = availableScopes(data)
  const disconnected = scope === 'sales-orders' && data?.salesOrderConnected === false
  const active = !!data?.items.some((item) => item.status === 'running')
  const ready = !!data?.requestToken && (data.configured || scope === 'sales-orders') && scopes.includes(scope)
    && !disconnected && !active
  return { scopes, disconnected, active, ready }
}

export function useDirectorySync(scope: SyncScope, onDenied: () => void, onAccepted: () => void) {
  const { t } = useTranslation(undefined, { keyPrefix: 'directorySync' })
  const [revision, setRevision] = useState(0)
  const [historyRevision, setHistoryRevision] = useState(0)
  const [submitting, setSubmitting] = useState<SyncMode>()
  const [acceptedId, setAcceptedId] = useState<string>()
  const [failure, setFailure] = useState<{ message: string; uncertain: boolean }>()
  const locked = useRef(false)
  // A pending connector check must not trigger a write after leaving this scope or losing access.
  useLayoutEffect(() => () => { locked.current = false }, [scope])
  const latest = useSWR<RunPage>(latestUrl, loadModule<RunPage>, {
    ...useSyncOptions(onDenied),
    // Refresh the current entries after the batch read, including the final running → finished transition.
    onSuccess: () => setRevision((value) => value + 1),
  })
  const { data, isValidating, mutate } = latest
  const accepted = data?.items.find((item) => item.id === acceptedId)
  const waiting = !!acceptedId && !accepted
  const { scopes, disconnected, active, ready } = syncState(data, scope)
  const running = waiting || active
  if (accepted) setAcceptedId(undefined)

  useEffect(() => {
    if (!running || isValidating || submitting) return
    const timer = window.setTimeout(() => void mutate(), 3000)
    return () => window.clearTimeout(timer)
  }, [running, revision, isValidating, submitting, mutate])

  const refresh = () => {
    if (isValidating || locked.current) return
    setFailure(undefined)
    // Older pages and finished historical entries need an explicit refresh, not a read on every tick.
    setHistoryRevision((value) => value + 1)
    void mutate()
  }
  const canStart = ready && !latest.error && !failure?.uncertain && !waiting && !isValidating && !submitting
  async function start(mode: SyncMode, fullScan = false) {
    if (!canStart || locked.current || !data) return
    locked.current = true
    setSubmitting(mode)
    setFailure(undefined)
    let checking = scope === 'sales-orders' && data.salesOrderConnected === true
    try {
      let current = data
      if (checking) {
        // The connector may have gone offline since the last refresh or while confirming.
        current = await loadModule<RunPage>(latestUrl)
        if (!locked.current) return
        if (!syncState(current, scope).ready) {
          await mutate(current, { revalidate: false })
          return
        }
        checking = false
      }
      const id = await startSync(mode, current.requestToken, scope, fullScan)
      setAcceptedId(id)
      onAccepted()
    } catch (error) {
      if (isUnauthorizedError(error) || isForbiddenError(error)) return onDenied()
      if (checking) {
        setFailure({ uncertain: false, message: getApiErrorMessage(error, t('readFailed')) })
        return
      }
      const response = axios.isAxiosError<string | { error?: string }>(error) ? error.response : undefined
      const body = response?.data
      const detail = typeof body === 'string' ? body : body?.error
      const uncertain = !response || response.status >= 500
      const message = getApiErrorMessage(error, typeof detail === 'string' ? detail.trim() : '')
      setFailure({ uncertain, message: uncertain ? [message, t('unknownResult')].filter(Boolean).join(' ') : message || t('startFailed') })
    } finally {
      locked.current = false
      setSubmitting(undefined)
    }
    // A conflict or a lost response can also mean that a run exists. Never replay the POST.
    void mutate()
  }

  return { latest, revision, historyRevision, submitting, waiting, running, failure: failure?.message, scopes, disconnected, canStart, start, refresh }
}
