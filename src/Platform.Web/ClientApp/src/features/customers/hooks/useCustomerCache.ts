import { useSWRConfig } from 'swr'
import type { ContactsData, CustomerDetailsData } from '../api/customerModulesApi'
import { customersUrl, customerUrl, type Customer, type CustomerList } from '../api/customersApi'

type ListItem = CustomerList['items'][number]

/** Patch every cached page that actually contains the record, including unmounted return destinations. */
export function useRemoveCustomerRecord<T extends CustomerList | ContactsData>(url: string) {
  const { cache, mutate } = useSWRConfig()
  const prefix = `${url}?page=`
  return async (id: string) => {
    const removed = customerUrl(id)
    const updates = []
    for (const key of cache.keys()) {
      if (url === customersUrl && (key === removed || key.startsWith(`${removed}/contacts?page=`))) {
        // Cancel in-flight detail and contact reads without refetching a deleted customer.
        updates.push(mutate(key, null, { revalidate: false }))
      } else if (key.startsWith(prefix) && cache.get(key)?.data !== null) {
        updates.push(mutate<T | null>(key, (current) => {
          if (!current) return current
          const items = current.items.filter((item) => customerUrl(item.id) !== removed)
          return items.length === current.items.length ? current : { ...current, items, total: current.total - 1 }
        }))
      }
    }
    await Promise.all(updates)
  }
}

function matchesFilters(key: string, customer: Customer) {
  const params = new URLSearchParams(key.slice(key.indexOf('?')))
  const status = params.get('status')
  const term = params.get('search')?.toLowerCase()
  return (
    (!status || status === customer.registrationStatus) &&
    (!term || customer.fullName.toLowerCase().includes(term) || customer.shortName?.toLowerCase().includes(term))
  )
}

/** Patch confirmed fields before unlocking. Never carry a row into a scope it no longer matches.
 * Mounted keys revalidate to fill gaps and reconcile totals with the database. */
export function useCustomerCache() {
  const { cache, mutate } = useSWRConfig()
  return async (id: string, saved: Partial<Omit<ListItem, 'id'>>) => {
    const detailsUrl = customerUrl(id)
    const matches = (customer: Customer) => customerUrl(customer.id) === detailsUrl
    const updates = []
    for (const key of cache.keys()) {
      if (!key.startsWith(`${customersUrl}?page=`)) continue
      const record = (cache.get(key)?.data as CustomerList | null | undefined)?.items.find(matches)
      if (!record || (saved.contactCount !== undefined && saved.contactCount === record.contactCount)) continue
      updates.push(
        mutate<CustomerList>(key, (current) => {
          if (!current) return current
          const items = current.items.flatMap((item) => {
            if (!matches(item)) return [item]
            const updated = { ...item, ...saved }
            return matchesFilters(key, updated) ? [updated] : []
          })
          return { ...current, items, total: current.total - (current.items.length - items.length) }
        })
      )
    }
    if (saved.contactCount === undefined) {
      updates.push(
        mutate<CustomerDetailsData>(
          detailsUrl,
          (current) =>
            current && {
              ...current,
              customer: { ...current.customer, ...saved },
            }
        )
      )
    }
    await Promise.all(updates)
  }
}
