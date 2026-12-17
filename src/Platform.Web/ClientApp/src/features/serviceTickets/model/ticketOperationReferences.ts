export interface Reference { id: string; ticketId: string | null; type: string }
const storageKey = 'service-ticket:pending'

export function readReference(owner: string, ticketId: string | null): Reference | null {
  try {
    const stored = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as { owner: string; items: Reference[] } | null
    if (stored?.owner === owner) return stored.items.find((item) => item.ticketId === ticketId) ?? null
    if (stored) sessionStorage.removeItem(storageKey)
  } catch { /* Storage may be unavailable. */ }
  return null
}

export function storeReference(owner: string, ticketId: string | null, reference: Reference | null) {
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
