import { useEffect, useState } from 'react'
import { useSWRConfig } from 'swr'
import type { ContactsData } from './customerModulesApi'
import { customerUrl, type CustomerList } from './customersApi'
import { useCustomerResource } from './useCustomerResource'

export const customerPageSize = 30
const lastPage = (total: number) => Math.max(1, Math.ceil(total / customerPageSize))

export function useCustomerPage<T extends CustomerList | ContactsData>(
  url: string,
  load: (key: string) => Promise<T>,
  { page, setPage, opened, customerId, onPageLoaded }: {
    page: number
    setPage: (page: number) => void
    opened: boolean
    customerId?: string
    onPageLoaded?: (data: T) => void
  }
) {
  const { cache, mutate } = useSWRConfig()
  const [correction, setCorrection] = useState<{ from: number; to: number } | null>(null)
  const prefix = `${url}?page=`
  const key = `${prefix}${page}`
  const resource = useCustomerResource(key, async (url) => {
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
      setCorrection(page > last ? { from: page, to: last } : null)
      if (!opened && page <= last) onPageLoaded?.(result)
    },
  })

  // Only a fresh response or a confirmed removal may redirect. Keep the editor on its original page.
  useEffect(() => {
    if (!correction || opened) return
    if (correction.from === page && !resource.unavailable) setPage(correction.to)
    setCorrection(null)
  }, [correction, opened, page, setPage, resource.unavailable])

  const removeFromCache = async (id: string) => {
    const removed = customerUrl(id)
    // A delete can finish after a page change. Target this collection, not SWR's current bound key.
    const pages = await mutate<T | null>(
      (key) => typeof key === 'string' && key.startsWith(prefix) && cache.get(key)?.data !== null,
      (current) => {
        if (!current) return current
        const items = current.items.filter((item) => customerUrl(item.id) !== removed)
        return items.length === current.items.length ? current : { ...current, items, total: current.total - 1 }
      }
    )
    const updated = pages.find((result) => result?.page === page)
    if (updated && page > lastPage(updated.total)) setCorrection({ from: page, to: lastPage(updated.total) })
    if (!customerId) {
      // Customer deletion cascades to the profile and all its contact pages.
      await mutate((key) => typeof key === 'string' && (key === removed || key.startsWith(`${removed}/contacts?page=`)), null)
    }
  }

  // A checked but out-of-range response is useful for conflict detection, never as an empty view.
  const result = resource.phase === 'pending' || resource.phase === 'failed' ? undefined : resource.data
  return { ...resource, result, removeFromCache }
}
