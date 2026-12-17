const drafts = new Map<string, unknown>()
let currentOwner: string | undefined
export function setTicketDraftOwner(owner: string) {
  if (currentOwner !== owner) drafts.clear()
  currentOwner = owner
}
export function clearTicketDrafts() { drafts.clear() }
export function getTicketDraft<T>(owner: string, key: string) {
  return currentOwner === owner ? drafts.get(key) as T | undefined : undefined
}
export function putTicketDraft<T>(owner: string, key: string, values: T) {
  if (currentOwner === owner) drafts.set(key, structuredClone(values))
}
export function deleteTicketDraft(key: string) { drafts.delete(key) }
export function deleteTicketDraftsFor(ticketId: string) {
  for (const key of drafts.keys()) if (key.startsWith(`${ticketId}:`)) drafts.delete(key)
}
