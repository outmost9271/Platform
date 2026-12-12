import { useSWRConfig } from 'swr'
import type { CustomerDetailsData } from './customerModulesApi'
import { customersUrl, customerUrl, type Customer, type CustomerInput, type CustomerList } from './customersApi'

/** Patch the same customer in both views before unlocking. SWR then revalidates mounted keys
 * in the background and discards reads that started before this mutation. */
export function useCustomerCache() {
  const { cache, mutate } = useSWRConfig()
  return async (id: string, saved: Partial<CustomerInput>) => {
    const detailsUrl = customerUrl(id)
    const matches = (customer: Customer) => customerUrl(customer.id) === detailsUrl
    const update = (customer: Customer) => matches(customer) ? { ...customer, ...saved } : customer
    await Promise.all([
      mutate<CustomerList>(
        (key) => typeof key === 'string' && key.startsWith(`${customersUrl}?page=`) &&
          cache.get(key)?.data?.items.some(matches),
        (current) => current && { ...current, items: current.items.map(update) }
      ),
      mutate<CustomerDetailsData>(detailsUrl, (current) => current && { ...current, customer: update(current.customer) }),
    ])
  }
}
