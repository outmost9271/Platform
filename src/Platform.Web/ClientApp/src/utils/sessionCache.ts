import { useMemo } from 'react'
import type { Cache, Middleware, ScopedMutator } from 'swr'

export const profileKey = '/api/account/profile'

// Only these GETs are independent of the current account. Captcha challenges are not configuration.
export const isPublicPost = (key: string) => /^\/api\/posts(?:\/(?:latest|[\w-]{8}))?$/.test(key)

function isPrivateResource(key: string) {
  // cache.keys() includes SWR's serialized tuple keys (reports and admin queries).
  if (key.startsWith('@"/api/')) return true
  if (key === profileKey || key === '/api/config' || key === '/api/captcha') return false
  return key.startsWith('/api/') && !isPublicPost(key)
}

const sessions = new WeakMap<Cache, SessionCache>()

export function sessionFor(cache: Cache, mutate: ScopedMutator) {
  let session = sessions.get(cache)
  if (!session) {
    session = new SessionCache(cache, mutate)
    sessions.set(cache, session)
  }
  return session
}

class SessionCache {
  generation = 0
  profileRequest = 0
  owner?: string
  signedOut = false
  exiting = false

  constructor(private cache: Cache, private mutate: ScopedMutator) {}

  beginVerification() {
    this.signedOut = false
    void this.clearProfile()
    return this.profileRequest + 1
  }

  beginLogout() {
    if (this.exiting) return false
    this.exiting = true
    return true
  }

  forgetOwner() {
    this.owner = undefined
    this.signedOut = true
  }

  endLogout() {
    this.exiting = false
  }

  clearProfile() {
    // Logout can originate inside the workspace that has just been retired.
    this.profileRequest++
    return this.mutate(profileKey, undefined, { revalidate: false })
  }

  retire() {
    this.generation++
    for (const key of this.cache.keys()) {
      if (!isPrivateResource(key)) continue
      // In SWR 2.5 revalidate:false leaves the old in-flight/dedupe marker alive. Revalidation
      // drops that marker; the retiring scope is already paused, so it cannot issue a new read.
      void this.mutate(key, undefined, { revalidate: true })
    }
  }

  // Extend the existing provider, never create one under Activity. Only an identity boundary
  // remounts the workspace (including keepPreviousData refs), not a route change or a retry.
  workspace(generation: number) {
    const expired = () => generation !== this.generation
    // Guard both bound and scoped mutations invoked by late write callbacks after unmount.
    const guard = <T extends (...args: any[]) => Promise<unknown>>(fn: T) =>
      ((...args: Parameters<T>) => expired() ? Promise.resolve(undefined) : fn(...args)) as T
    const protectWrites: Middleware = (next) => function useSessionResource(key, fetcher, config) {
      const response = next(key, fetcher, config)
      const mutate = useMemo<typeof response.mutate>(() => guard<typeof response.mutate>(response.mutate), [response.mutate])
      // Preserve SWR's lazy subscription getters instead of spreading the response.
      return {
        mutate,
        get data() { return response.data },
        get error() { return response.error },
        get isLoading() { return response.isLoading },
        get isValidating() { return response.isValidating },
      }
    }
    return { isPaused: expired, use: [protectWrites], mutate: guard(this.mutate) }
  }
}
