import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSWRConfig } from 'swr'
import type { ContactsData } from '../api/customerModulesApi'
import { customerUrl, type CustomerList } from '../api/customersApi'
import { customerDrillRequest } from '../model/customerDrill'
import { useRemoveCustomerRecord } from './useCustomerCache'
import { useCustomerResource } from './useCustomerResource'

export const customerPageSize = 30
const lastPage = (total: number) => Math.max(1, Math.ceil(total / customerPageSize))

/** Reset local pagination on a scope change without unmounting an open editor. */
export function useCustomerPanelPage(customerId: string, tab: 'contacts' | 'follow-ups') {
  const [params] = useSearchParams()
  const { mutate } = useSWRConfig()
  const filters = customerDrillRequest(params, tab)
  const scope = JSON.stringify([customerId, tab, filters])
  const [current, setCurrent] = useState({ scope, page: 1 })
  const page = current.scope === scope ? current.page : 1
  const setPage = (next: number) => setCurrent({ scope, page: next })
  if (current.scope !== scope) setPage(1)
  const refreshCounts = () => {
    // A filtered page cannot tell us how a write changed the full customer snapshot.
    if (filters) void mutate(customerUrl(customerId))
  }
  return { filters, page, setPage, refreshCounts }
}

export function useCustomerPage<T extends CustomerList | ContactsData>(
  url: string,
  load: (key: string) => Promise<T>,
  { page, setPage, opened, customerId, onPageLoaded, filters }: {
    filters?: Partial<Record<'search' | 'status' | 'from' | 'to' | 'employment', string>> | null
    page: number
    setPage: (page: number) => void
    opened: boolean
    customerId?: string
    onPageLoaded?: (data: T) => void
  }
) {
  const { cache } = useSWRConfig()
  const removeRecord = useRemoveCustomerRecord<T>(url)
  const [correction, setCorrection] = useState<{ from: string; to: number } | null>(null)
  const params = new URLSearchParams({ page: String(page) })
  for (const [name, value] of Object.entries(filters ?? {})) {
    if (value) params.set(name, value)
  }
  const key = `${url}?${params}`
  // A debounced search has no active scope until both the query and first page are committed.
  const resource = useCustomerResource(filters === null ? null : key, async (url) => {
    const result = await load(url)
    if (result.page !== page || (!result.items.length && result.total > (page - 1) * customerPageSize)) {
      throw new Error('Invalid customer page')
    }
    return result
  }, {
    customerId,
    pageState: (result) => {
      if (result.page !== page || page > lastPage(result.total)) return 'pending'
      if (!result.items.length) return result.total === 0 ? 'empty' : 'pending'
      return 'ready'
    },
    onSuccess: (result) => {
      const last = lastPage(result.total)
      setCorrection(page > last ? { from: key, to: last } : null)
      if (!opened && page <= last) onPageLoaded?.(result)
    },
  })

  // Only a fresh response or a confirmed removal may redirect. Keep the editor on its original page.
  if (correction && !opened) {
    setCorrection(null)
    if (filters !== null && correction.from === key && !resource.unavailable) setPage(correction.to)
  }

  const removeFromCache = async (id: string) => {
    await removeRecord(id)
    // Different filters can have the same page number but different totals.
    const updated = cache.get(key)?.data as T | null | undefined
    if (updated && page > lastPage(updated.total)) setCorrection({ from: key, to: lastPage(updated.total) })
  }

  // A checked but out-of-range response is useful for conflict detection, never as an empty view.
  const result = resource.phase === 'pending' || resource.phase === 'failed' ? undefined : resource.data
  return { ...resource, result, removeFromCache }
}
