import { useSWRConfig } from 'swr'
import type { Contact, ContactsData, CustomerDetailsData } from '../api/customerModulesApi'
import { customersUrl, customerUrl, type CustomerCompanyInfo, type CustomerList } from '../api/customersApi'

type ListItem = CustomerList['items'][number]

/** Patch every cached page that actually contains the record, including unmounted return destinations. */
export function useRemoveCustomerRecord<T extends CustomerList | ContactsData>(url: string) {
  const { cache, mutate } = useSWRConfig()
  const prefix = `${url}?page=`
  return async (id: string) => {
    const removed = customerUrl(id)
    const updates = []
    for (const key of cache.keys()) {
      if (url === customersUrl && (key === removed || key.startsWith(`${removed}/`))) {
        // Invalidate the entire customer, including contact options and independent follow-up pages.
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

/** Editing cannot change creation dates. Let the server recompute membership and pagination
 * for employment scopes that may have changed, including its contact completeness rule. */
export function useContactCache(customerId: string) {
  const { cache, mutate } = useSWRConfig()
  const customer = customerUrl(customerId)
  const prefix = `${customer}/contacts?page=`
  return async (before: Contact, saved: Contact) => {
    if (before.id !== saved.id || customerUrl(before.customerId) !== customer || customerUrl(saved.customerId) !== customer) return
    const updates = []
    for (const key of cache.keys()) {
      if (!key.startsWith(prefix) || cache.get(key)?.data === null) continue
      const employment = new URLSearchParams(key.slice(key.indexOf('?'))).get('employment')
      const recheck = employment === 'complete' || (employment && before.isEmployed !== saved.isEmployed)
      updates.push(mutate<ContactsData | null>(key, (current) => {
        if (!current) return current
        if (recheck) return undefined
        const items = current.items.map((item) => item.id === saved.id ? saved : item)
        return { ...current, items }
      }))
    }
    await Promise.all(updates)
  }
}

function matchesFilters(key: string, customer: ListItem) {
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
  return async (id: string, saved: Partial<Omit<ListItem, 'id'>>, company?: CustomerCompanyInfo) => {
    const detailsUrl = customerUrl(id)
    const matches = (customer: ListItem) => customerUrl(customer.id) === detailsUrl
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
              customer: { ...current.customer, ...saved, ...company },
            }
        )
      )
    }
    await Promise.all(updates)
  }
}
