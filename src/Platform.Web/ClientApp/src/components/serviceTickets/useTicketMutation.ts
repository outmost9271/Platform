import axios from 'axios'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { moduleMutationOptions } from '@Utils/ModuleApi'
import { type OperationReceipt, type TicketDetailsData, type TicketError, type TicketList, ticketsUrl } from './serviceTicketsApi'

interface Reference { id: string; ticketId: string | null; type: string }
interface Submission {
  method: 'post' | 'put' | 'delete'
  url: string
  data?: object
  etag?: string
  confirmation?: string
  type: string
}
const storageKey = 'service-ticket:pending'
export function newTicketOperationId() {
  // getRandomValues is also available in the HTTP-only internal test environment.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
function readReference(owner: string, ticketId: string | null): Reference | null {
  try {
    const stored = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as { owner: string; items: Reference[] } | null
    if (stored?.owner === owner) return stored.items.find((item) => item.ticketId === ticketId) ?? null
    if (stored) sessionStorage.removeItem(storageKey)
  } catch { /* Storage may be unavailable. */ }
  return null
}
function storeReference(owner: string, ticketId: string | null, reference: Reference | null) {
  try {
    readReference(owner, ticketId)
    const stored = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as { owner: string; items: Reference[] } | null
    const items = (stored?.owner === owner ? stored.items : []).filter((item) => item.ticketId !== ticketId)
    if (reference) items.push(reference)
    if (items.length) sessionStorage.setItem(storageKey, JSON.stringify({ owner, items }))
    else sessionStorage.removeItem(storageKey)
  } catch { /* The in-memory reference still protects the open form. */ }
}
export function clearTicketOperationReferences() {
  try { sessionStorage.removeItem(storageKey) } catch { /* Storage may be unavailable. */ }
}

export function useTicketMutation(owner: string, ticketId: string | null, onApplied: (receipt: OperationReceipt) => void) {
  const [pending, setPending] = useState<Reference | null>(() => readReference(owner, ticketId))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<TicketError | null>(null)
  const original = useRef<Submission | null>(null)
  const active = useRef(pending)
  const locked = useRef(false)
  const onAppliedRef = useRef(onApplied)
  useLayoutEffect(() => { onAppliedRef.current = onApplied }, [onApplied])
  const clearError = () => setError(null)

  function update(reference: Reference | null) {
    active.current = reference
    setPending(reference)
    storeReference(owner, ticketId, reference)
    if (!reference) original.current = null
  }
  function confirm(receipt: OperationReceipt, reference: Reference) {
    if (receipt?.operationId !== reference.id || !['applied', 'not_applied'].includes(receipt.outcome) ||
      (receipt.outcome === 'applied' && (!receipt.ticketId || receipt.operationType !== reference.type))) throw new Error('invalid operation receipt')
    update(null)
    if (receipt.outcome === 'applied') {
      setError(null)
      onAppliedRef.current(receipt)
    } else setError({ code: 'operation_finalized' })
  }
  const get = async <T>(path: string) => (await axios.get<T>(path, { timeout: 12000 })).data
  const getToken = async () => {
    if (ticketId) {
      try { return (await get<TicketDetailsData>(`${ticketsUrl}/${ticketId}`)).requestToken } catch (error) {
        if (!axios.isAxiosError(error) || error.response?.status !== 404) throw error
      }
    }
    return (await get<TicketList>(ticketsUrl)).requestToken
  }
  async function lookup(reference: Reference) {
    const receipt = await get<OperationReceipt>(`${ticketsUrl}/operations/${reference.id}`)
    if (active.current?.id === reference.id) confirm(receipt, reference)
  }
  async function recover(action: 'query' | 'retry' | 'resolve') {
    const reference = active.current
    if (!reference || locked.current) return false
    if (action === 'retry' && original.current) return execute(reference, original.current)
    locked.current = true
    setBusy(true)
    try {
      if (action === 'resolve') {
        const token = await getToken()
        const result = await axios.post<OperationReceipt>(`${ticketsUrl}/operations/${reference.id}/resolve`, null, { ...moduleMutationOptions(token), timeout: 15000 })
        confirm(result.data, reference)
      } else await lookup(reference)
      return true
    } catch (e) {
      if (axios.isAxiosError(e) && e.response?.status === 401) setError({ status: 401 })
      return false
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!pending || error?.status === 401) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const delays = [1000, 2000, 4000]
    const next = (index: number) => {
      if (stopped || index === delays.length) return
      timer = setTimeout(() => {
        if (active.current?.id !== pending.id) return
        void recover('query').then((done) => { if (!done) next(index + 1) })
      }, delays[index])
    }
    next(0)
    return () => { stopped = true; clearTimeout(timer) }
    // A polling cycle is scoped to one immutable operation reference.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, error?.status])

  async function execute(reference: Reference, submission: Submission) {
    locked.current = true
    setBusy(true)
    setError(null)
    let sent = false
    try {
      const token = await getToken()
      const headers: Record<string, string> = { ...moduleMutationOptions(token).headers, 'Idempotency-Key': reference.id }
      if (submission.etag) headers['If-Match'] = submission.etag
      if (submission.confirmation) headers['X-Ticket-Confirmation'] = submission.confirmation
      sent = true
      const { data } = await axios.request<OperationReceipt>({ ...submission, headers, timeout: 15000 })
      confirm(data, reference)
      return true
    } catch (e) {
      const response = axios.isAxiosError<TicketError>(e) ? e.response : undefined
      const status = response?.status
      const code = response?.data?.code
      if (sent && (!status || status >= 500 || code === 'operation_finalized' || code === 'antiforgery_failed')) {
        update(reference)
        try { await lookup(reference) } catch { /* A missing receipt is not a definite failure. */ }
      } else {
        // If this is already a recovery, definitive transport errors do not establish the outcome of the original request.
        if (!active.current) update(null)
        setError({ ...response?.data, status, retryAfter: response?.headers['retry-after'] as string | undefined })
      }
      return false
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  function submit(input: Submission) {
    if (locked.current || active.current) return Promise.resolve(false)
    const reference = { id: newTicketOperationId(), ticketId, type: input.type }
    original.current = structuredClone(input)
    // Persist only an identifier before dispatching; a reload must first check the receipt.
    storeReference(owner, ticketId, reference)
    return execute(reference, original.current)
  }
  return { submit, recover, pending, canRetry: Boolean(original.current), busy, error, clearError }
}
export type TicketMutation = ReturnType<typeof useTicketMutation>
