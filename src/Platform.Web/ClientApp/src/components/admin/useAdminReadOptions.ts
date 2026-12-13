import { isAxiosError } from 'axios'
import { useSWRConfig } from 'swr'
import type { RequestResponse } from '@Api'

export function adminAccessDenied(error?: RequestResponse) {
  const status = error?.status ?? (isAxiosError(error) ? error.response?.status : undefined)
  return status === 401 || status === 403
}

export function useAdminReadOptions(onDenied?: () => void) {
  const { mutate } = useSWRConfig()
  return {
    refreshInterval: 0,
    keepPreviousData: false,
    shouldRetryOnError: false,
    onError(error: RequestResponse, key: string) {
      // A later network error must not bring back a snapshot rejected by the server.
      const denied = adminAccessDenied(error)
      if (denied) onDenied?.()
      if (denied || error?.status === 404) void mutate(key, undefined, { revalidate: false })
    },
  }
}
