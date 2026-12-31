import axios from 'axios'
import { isNotFoundError } from '@Shared/api/httpError'
import type { PagedResponse } from '@Shared/api/moduleApi'

export interface OrderRow {
  id: string
  sourceId: string
  number: string | null
  name: string | null
  ownerId: string
  ownerName: string
  customerName: string | null
  // Keep the JSON decimal literal, including digits beyond Number's precision.
  amount: string | null
  currency: string | null
  orderDate: string | null
  status: string | null
  projectName: string | null
  sourceModifiedAt: string | null
  syncedAt: string
}

export type ContractFile = { id: string; name: string; size: number }

export interface OrderDetail extends OrderRow {
  remark: string | null
  linkedProjectId: string | null
  webFields?: Record<string, string | null> | null
  contractFiles?: ContractFile[] | null
}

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

function decodeContractFiles(value: unknown) {
  if (!Array.isArray(value)) return []
  const files = new Map<string, ContractFile>()
  for (const file of value) {
    if (typeof file?.id !== 'string' || !/^[0-9a-f]{64}$/.test(file.id) || files.has(file.id)) continue
    if (typeof file.name !== 'string' || !file.name.trim() || /^[. ]+$|[/\\\p{Cc}\p{Bidi_Control}]/u.test(file.name)) continue
    if (!Number.isSafeInteger(file.size) || file.size <= 0) continue
    files.set(file.id, { id: file.id, name: file.name, size: file.size })
  }
  return [...files.values()]
}

export async function loadContract(orderId: string, file: ContractFile, signal: AbortSignal) {
  const { data, headers, status } = await axios.get<Blob>(`${orderUrl(orderId)}/contracts/${encodeURIComponent(file.id)}`, {
    signal, responseType: 'blob', adapter: 'fetch',
    fetchOptions: { mode: 'same-origin', redirect: 'error', cache: 'no-store' },
  })
  // A login page or a truncated response must never be saved as the contract.
  const disposition = headers['content-disposition']
  if (status !== 200 || typeof disposition !== 'string' || !/^attachment\s*(?:;|$)/i.test(disposition) || data.size !== file.size) {
    throw new Error('Invalid sales order attachment')
  }
  return data
}

export async function loadOrder(url: string) {
  try {
    const order = await readOrders<OrderDetail>(url)
    if (orderUrl(order.id) !== url) throw new Error('Unexpected sales order ID')
    return { ...order, contractFiles: decodeContractFiles(order.contractFiles) }
  } catch (error) {
    // A missing order supersedes any previously cached detail, even on a later failed refresh.
    if (isNotFoundError(error)) return null
    throw error
  }
}
