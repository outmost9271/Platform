import LZString from 'lz-string'
import { gzip, ungzip } from 'pako'
import type { Cache, State } from 'swr'
import { isPublicPost } from './sessionCache'

const LEGACY_CACHE_KEY = 'platform-cache'
const IDB_DB_NAME = 'platform-cache'
const IDB_STORE = 'swr'
const IDB_KEY = 'cache-map'

type Entry = [string, State]

// The brand has its own synchronous snapshot. Never hydrate identity, captcha, query arguments,
// optimistic state or errors (which can contain request details), including from pre-upgrade caches.
export function publicPostEntries(entries: Iterable<Entry>) {
  const result: Entry[] = []
  for (const [key, state] of entries) {
    if (typeof key === 'string' && isPublicPost(key) && state?.data !== undefined) {
      result.push([key, { data: state.data }])
    }
  }
  return result
}

class PersistentCache extends Map<string, State> {
  set(key: string, state: State) {
    if (isPublicPost(key) && this.get(key)?.data !== state.data) schedulePersist()
    return super.set(key, state)
  }

  delete(key: string) {
    if (isPublicPost(key)) schedulePersist()
    return super.delete(key)
  }

  hydrate(entries: Entry[]) {
    for (const [key, state] of publicPostEntries(entries)) {
      // A live request or mutation always wins over asynchronous hydration.
      if (!this.has(key)) super.set(key, state)
    }
  }
}

const inMemoryCache = new PersistentCache()
let dbPromise: Promise<IDBDatabase> | undefined
let initialized = false
let dirty = false
let persistTimer: number | undefined

function openDB() {
  return dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(IDB_DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function encodeMap() {
  return gzip(new TextEncoder().encode(JSON.stringify(publicPostEntries(inMemoryCache))))
}

function hydrateLegacy() {
  try {
    const raw = localStorage.getItem(LEGACY_CACHE_KEY)
    if (!raw) return
    localStorage.removeItem(LEGACY_CACHE_KEY)
    inMemoryCache.hydrate(JSON.parse(LZString.decompress(raw) || '[]'))
    schedulePersist()
  } catch (e) {
    console.warn('[cache] legacy migration failed', e)
  }
}

async function hydrate() {
  if (typeof indexedDB === 'undefined') return hydrateLegacy()
  try {
    const db = await openDB()
    const store = db.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE)
    const req = store.get(IDB_KEY)
    req.onsuccess = () => {
      if (!req.result) return hydrateLegacy()
      try {
        const decoded = new TextDecoder().decode(ungzip(new Uint8Array(req.result)))
        inMemoryCache.hydrate(JSON.parse(decoded))
        // Scrub old private snapshots in the same transaction, even if no public page is visited.
        store.put(encodeMap(), IDB_KEY)
      } catch (e) {
        console.warn('[cache] decode failed, attempting legacy migration', e)
        store.delete(IDB_KEY)
        hydrateLegacy()
        return
      }
      try { localStorage.removeItem(LEGACY_CACHE_KEY) } catch { /* Storage may be blocked. */ }
    }
    req.onerror = hydrateLegacy
  } catch (e) {
    console.warn('[cache] openDB failed, falling back to localStorage', e)
    hydrateLegacy()
  }
}

function persistLegacy() {
  try {
    const json = JSON.stringify(publicPostEntries(inMemoryCache))
    localStorage.setItem(LEGACY_CACHE_KEY, LZString.compress(json))
  } catch (e) {
    console.warn('[cache] fallback localStorage persist failed', e)
  }
}

async function flush() {
  if (!dirty) return
  dirty = false
  if (typeof indexedDB === 'undefined') return persistLegacy()
  try {
    const db = await openDB()
    const tx = db.transaction(IDB_STORE, 'readwrite')
    tx.objectStore(IDB_STORE).put(encodeMap(), IDB_KEY)
    tx.onabort = persistLegacy
  } catch {
    persistLegacy()
  }
}

function schedulePersist() {
  if (typeof window === 'undefined') return
  dirty = true
  if (persistTimer !== undefined) return
  persistTimer = window.setTimeout(() => {
    persistTimer = undefined
    void flush()
  }, 3000)
}

export const localCacheProvider = (): Cache => {
  if (!initialized && typeof window !== 'undefined') {
    initialized = true
    void hydrate()
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void flush()
    })
    window.addEventListener('beforeunload', flush, { capture: true })
  }
  return inMemoryCache
}

export const clearLocalCache = async () => {
  try {
    if (typeof indexedDB !== 'undefined') {
      const db = await openDB()
      db.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE).delete(IDB_KEY)
    }
  } catch (e) {
    console.warn('[cache] clear idb failed', e)
  }
  try { localStorage.removeItem(LEGACY_CACHE_KEY) } catch { /* Storage may be blocked. */ }
  dirty = false
  inMemoryCache.clear()
  window.location.reload()
}
