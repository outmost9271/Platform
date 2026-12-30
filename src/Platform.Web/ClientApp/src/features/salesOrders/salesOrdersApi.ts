import axios from 'axios'
import { isNotFoundError } from '@Shared/api/httpError'
import type { PagedResponse } from '@Shared/api/moduleApi'

interface Order {
  id: string
  sourceId: string
  number: string | null
  name: string | null
  ownerId: string
  ownerName: string
  customerName: string | null
  amount: number | null
  currency: string | null
  orderDate: string | null
  status: string | null
  projectName: string | null
  remark: string | null
  sourceModifiedAt: string | null
  syncedAt: string
}

// Keep the JSON decimal literal for display, including digits beyond Number's precision.
type OrderDetail = Omit<Order, 'amount'> & { amount: string | null }
export type OrderRow = Omit<OrderDetail, 'remark'>
export type OrderOwner = { id: string; name: string }
interface OrdersPage extends PagedResponse<OrderRow> {
  page: number
  pageSize: number
  owners: OrderOwner[]
  statuses: string[]
  lastSyncedAt: string | null
}

export const ordersRoot = '/api/sales-orders'
export const orderUrl = (id: string) => `${ordersRoot}/${encodeURIComponent(id)}`

export function ordersUrl(page: number, search: string, ownerId?: string, status?: string | null) {
  const params = new URLSearchParams({ page: String(page) })
  if (search) params.set('search', search)
  if (ownerId) params.set('ownerId', ownerId)
  if (status) params.set('status', status)
  return `${ordersRoot}?${params}`
}

async function readOrders<T>(url: string): Promise<T> {
  const { data } = await axios.get<string>(url, { responseType: 'text' })
  return JSON.parse(data, (key: string, value: unknown, context?: { source?: string }) =>
    key === 'amount' && typeof value === 'number' ? context?.source ?? String(value) : value)
}

export async function loadOrders(url: string) {
  const result = await readOrders<OrdersPage>(url)
  const lastPage = Math.max(1, Math.ceil(result.total / result.pageSize))
  return { ...result, url, lastPage }
}

export async function loadOrder(url: string) {
  try {
    const order = await readOrders<OrderDetail>(url)
    if (orderUrl(order.id) !== url) throw new Error('Unexpected sales order ID')
    return order
  } catch (error) {
    // A missing order supersedes any previously cached detail, even on a later failed refresh.
    if (isNotFoundError(error)) return null
    throw error
  }
}
