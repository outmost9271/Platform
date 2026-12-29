import axios, { type AxiosInstance } from 'axios'
import { clearNavigationHistory } from '@App/navigation/navigationHistory'
import { clearTicketDrafts, clearTicketOperationReferences } from '@Features/serviceTickets/public/session'

const version = /^[0-9a-f]{32}$/
const header = 'X-ATrust-View'

// An invalid marker fails closed: it must not expose the local password form or supply an arbitrary header.
export function readATrustView(marker: Pick<HTMLMetaElement, 'content'> | null) {
  if (!marker) return undefined
  return version.test(marker.content) ? marker.content : 'anonymous'
}

// Only the initial document head determines the view. Never adopt a value from a peer or a later response.
export const aTrustView = typeof document === 'undefined' ? undefined
  : readATrustView(document.head.querySelector<HTMLMetaElement>('meta[name="atrust-session"]'))

export function isLocalApi(url: string | URL, base: string, origin: string) {
  const target = new URL(url, base)
  return target.origin === origin && /^\/api(?:\/|$)/i.test(target.pathname)
}

let channel: BroadcastChannel | undefined
let unmount: (() => void) | undefined
let leaving = false
let expires = 0
let timer: number | undefined

function clearPrivateState(forgetOperations: boolean) {
  clearNavigationHistory()
  clearTicketDrafts()
  if (forgetOperations) clearTicketOperationReferences()
}

// Unmount before navigating: discard private UI, including portals and unsaved-form unload guards.
export function leaveATrust(reason: 'logout' | 'expired' | 'changed' | 'restore') {
  if (!aTrustView || leaving) return
  leaving = true
  channel?.close()
  channel = undefined
  window.clearTimeout(timer)
  unmount?.()
  clearPrivateState(reason === 'logout' || reason === 'changed')
  if (reason === 'changed' || reason === 'restore') window.location.reload()
  else window.location.replace('/account/login')
}

function checkExpiry() {
  window.clearTimeout(timer)
  if (!Number.isFinite(expires) || !expires || leaving) return
  const remaining = expires - Date.now()
  if (remaining <= 0) leaveATrust('expired')
  else timer = window.setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647))
}

export function watchATrustExpiry(utc?: string) {
  if (!aTrustView || !utc) return
  expires = Date.parse(utc)
  checkExpiry()
}

function unauthorized() {
  // Public config can also fail on the login page. Never redirect that page to itself.
  if (!/^\/account\/login\/*$/i.test(window.location.pathname)) leaveATrust('expired')
}

function protectRequests(client: AxiosInstance, view: string) {
  client.interceptors.request.use((config) => {
    if (isLocalApi(client.getUri(config), document.baseURI, location.origin)) {
      config.headers.set(header, view, true)
      // XHR follows redirects with custom headers. Keep even a redirected request on this origin.
      config.adapter = 'fetch'
      config.fetchOptions = { ...config.fetchOptions, mode: 'same-origin', redirect: 'error' }
    } else config.headers.delete(header)
    return config
  })
  client.interceptors.response.use(undefined, (error) => {
    if (axios.isAxiosError(error) && error.response?.status === 401 && error.config?.headers.has(header)) unauthorized()
    throw error
  })
}

export function confirmATrustLogout(source: 'menu' | 'selection') {
  if (!aTrustView || leaving) return
  channel?.postMessage({ logout: aTrustView })
  if (source === 'menu') leaveATrust('logout')
  else clearPrivateState(true) // The form's 303 has already opened the signed-out page.
}

// A delayed sign-out of an old view cannot evict a newer signed-in document. A choice form may
// have no signed-in view, so its confirmed logout invalidates all views. No credentials travel here.
export function aTrustChange(view: string, message: unknown) {
  if (typeof message === 'string' && version.test(message) && message !== view) return 'changed'
  if (!message || typeof message !== 'object' || !('logout' in message)) return
  const source = message.logout
  if (source === 'anonymous') return 'logout'
  if (typeof source === 'string' && version.test(source) && (view === 'anonymous' || source === view)) return 'logout'
}

export function installATrust(generated: AxiosInstance, dispose: () => void) {
  const view = aTrustView
  if (!view) return
  unmount = dispose
  protectRequests(generated, view)
  protectRequests(axios, view)

  const fetch = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    const url = input instanceof Request ? input.url : input
    if (!isLocalApi(url, document.baseURI, location.origin)) {
      if (!headers.has(header)) return fetch(input, init)
      headers.delete(header)
      return fetch(input, { ...init, headers })
    }
    headers.set(header, view)
    const response = await fetch(input, { ...init, headers, mode: 'same-origin', redirect: 'error' })
    if (response.status === 401) unauthorized()
    return response
  }

  // No heartbeat: sleeping tabs check the absolute deadline, and history restores get a fresh document.
  document.addEventListener('visibilitychange', checkExpiry)
  window.addEventListener('focus', checkExpiry)
  window.addEventListener('pageshow', (event) => {
    checkExpiry()
    if (event.persisted) leaveATrust('restore')
  })

  if (!window.BroadcastChannel) return
  try {
    channel = new BroadcastChannel('platform.atrust')
  } catch { return } // Storage policy can prevent channel creation; the server still verifies every write.
  window.addEventListener('pagehide', () => {
    channel?.close()
    channel = undefined
  })
  channel.onmessage = ({ data }) => {
    const reason = aTrustChange(view, data)
    if (reason) leaveATrust(reason)
  }
  // A new document after SSO/303 can invalidate other views. Receivers only reload; they never echo.
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (view !== 'anonymous' && navigation?.type === 'navigate') channel.postMessage(view)
}
