import type { Cache } from 'swr'

export const localCacheProvider = (): Cache => new Map()

// API responses live only in this document. Keep brand and theme preferences intact.
export const clearLocalCache = () => window.location.reload()

// A different document may sign out while this one is in the browser's back/forward cache.
// Remove the old DOM (including portals) before it is frozen, not after it becomes visible again.
export function discardCachedPage(unmount: () => void) {
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) unmount()
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) clearLocalCache()
  })
}
