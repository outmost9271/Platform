import type { Cache } from 'swr'

export const localCacheProvider = (): Cache => new Map()

// API responses live only in this document. Keep brand and theme preferences intact.
export const clearLocalCache = () => window.location.reload()
