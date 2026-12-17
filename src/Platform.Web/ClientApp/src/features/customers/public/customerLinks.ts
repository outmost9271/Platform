import { customerOriginQuery, type RelatedTab } from '../model/customerDrill'

/** Only reconstruct a known customer tab, whitelisted filters and opaque list key, never a caller-provided URL. */
export function customerReturn(origin: unknown, tab: RelatedTab) {
  if (!origin || typeof origin !== 'object' || !('tab' in origin) || origin.tab !== tab ||
    !('customerId' in origin) || typeof origin.customerId !== 'string' || !origin.customerId) return
  const params = new URLSearchParams({ customer: origin.customerId, tab })
  if ('page' in origin && typeof origin.page === 'number' && Number.isSafeInteger(origin.page) && origin.page > 1) {
    params.set('page', String(origin.page))
  }
  if ('query' in origin && typeof origin.query === 'string') {
    for (const [key, value] of customerOriginQuery(new URLSearchParams(origin.query), tab)) params.set(key, value)
  }
  const listKey = 'listKey' in origin ? origin.listKey : undefined
  return { to: `/customers?${params}`, state: typeof listKey === 'string' ? { listKey } : null }
}
