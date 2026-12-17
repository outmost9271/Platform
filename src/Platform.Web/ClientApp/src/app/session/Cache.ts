import type { Cache } from 'swr'

// The old provider persisted public posts. Discard its snapshots without ever hydrating them.
export const localCacheProvider = (): Cache => {
  try { localStorage.removeItem('platform-cache') } catch { /* Storage may be blocked. */ }
  try { indexedDB.deleteDatabase('platform-cache') } catch { /* IndexedDB may be unavailable. */ }
  return new Map()
}

// API responses now live only in this document. Keep brand and theme preferences intact.
export const clearLocalCache = () => window.location.reload()
