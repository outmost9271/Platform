import { useState } from 'react'
import { useSWRConfig } from 'swr'
import type { ContactsData } from '../api/customerModulesApi'
import { customerUrl, type CustomerList } from '../api/customersApi'
import { useCustomerResource } from './useCustomerResource'

export const customerPageSize = 30
const lastPage = (total: number) => Math.max(1, Math.ceil(total / customerPageSize))

/** Only keep the entry point, never a stale copy of a row after polling or an access change. */
export function useCustomerSelection<T extends { id: string }>(items: T[] | undefined) {
  const [selection, select] = useState<{ id: string; trigger: HTMLButtonElement }>()
  const selected = selection && items?.find((item) => item.id === selection.id)
  if (selection && !selected) select(undefined)

  const close = () => {
    select(undefined)
    requestAnimationFrame(() => selection?.trigger.focus({ preventScroll: true }))
  }
  return { selected, select, close }
}

export function useCustomerPage<T extends CustomerList | ContactsData>(
  url: string,
  load: (key: string) => Promise<T>,
  { page, setPage, opened, customerId, onPageLoaded, filters }: {
    filters?: { search: string; status: string } | null
    page: number
    setPage: (page: number) => void
    opened: boolean
    customerId?: string
    onPageLoaded?: (data: T) => void
  }
) {
  const { cache, mutate } = useSWRConfig()
  const [correction, setCorrection] = useState<{ from: string; to: number } | null>(null)
  const prefix = `${url}?page=`
  const params = new URLSearchParams({ page: String(page) })
  if (filters?.search) params.set('search', filters.search)
  if (filters?.status) params.set('status', filters.status)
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
    const removed = customerUrl(id)
    // A delete can finish after a page change. Target this collection, not SWR's current bound key.
    await mutate<T | null>(
      (key) => typeof key === 'string' && key.startsWith(prefix) && cache.get(key)?.data !== null,
      (current) => {
        if (!current) return current
        const items = current.items.filter((item) => customerUrl(item.id) !== removed)
        return items.length === current.items.length ? current : { ...current, items, total: current.total - 1 }
      }
    )
    // Different filters can have the same page number but different totals.
    const updated = cache.get(key)?.data as T | null | undefined
    if (updated && page > lastPage(updated.total)) setCorrection({ from: key, to: lastPage(updated.total) })
    if (!customerId) {
      // Customer deletion cascades to the profile and all its contact pages.
      await mutate((key) => typeof key === 'string' && (key === removed || key.startsWith(`${removed}/contacts?page=`)), null)
    }
  }

  // A checked but out-of-range response is useful for conflict detection, never as an empty view.
  const result = resource.phase === 'pending' || resource.phase === 'failed' ? undefined : resource.data
  return { ...resource, result, removeFromCache }
}
