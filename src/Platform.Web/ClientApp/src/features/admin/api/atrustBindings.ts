import api, { ContentType } from '@Api'
import { isNotFoundError } from '@Shared/api/httpError'
import { moduleMutationOptions } from '@Shared/api/moduleApi'

export interface ATrustBinding {
  id: string
  directoryName: string
  loginName: string
  enabled: boolean
  revision: number | string
}

export type BindingChange =
  | { action: 'add'; directoryName: string; loginName: string }
  | { action: 'toggle' | 'remove'; binding: ATrustBinding }

export const bindingsUrl = (userId: string) => `/api/admin/users/${encodeURIComponent(userId)}/atrust-bindings`
export const hasControlCharacters = (value: string) => /\p{Cc}/u.test(value)

export function validBindingName(value: string) {
  const name = value.trim()
  return name.length > 0 && name.length <= 128 && !hasControlCharacters(value)
}

export async function readBindings(path: string) {
  try {
    const { data } = await api.request<ATrustBinding[]>({ path, method: 'GET', format: 'json', timeout: 15000 })
    if (!Array.isArray(data)) throw new Error('Invalid binding list')
    return data
  } catch (error) {
    // Only a GET for an existing standard user identifies a disabled feature.
    if (isNotFoundError(error)) return null
    throw error
  }
}

export async function writeBinding(path: string, change: BindingChange, signal: AbortSignal) {
  // Unlike module pages, the bindings array does not carry a request token.
  const { data } = await api.passkey.passkeyToken({ signal, timeout: 15000 })
  signal.throwIfAborted()
  if (!data?.token) throw new Error('Missing request token')
  const options = { ...moduleMutationOptions(data.token), signal, timeout: 15000 }
  if (change.action === 'add') {
    const body = { directoryName: change.directoryName.trim(), loginName: change.loginName.trim() }
    await api.request<void>({ ...options, method: 'POST', path, type: ContentType.Json, body })
    return
  }
  const { id, enabled, revision } = change.binding
  const item = `${path}/${encodeURIComponent(id)}`
  if (change.action === 'remove') {
    await api.request<void>({ ...options, method: 'DELETE', path: item, query: { revision } })
  } else {
    await api.request<void>({ ...options, method: 'PUT', path: item, type: ContentType.Json, body: { enabled: !enabled, revision } })
  }
}
