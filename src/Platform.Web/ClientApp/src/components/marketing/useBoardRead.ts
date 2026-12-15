import { useState } from 'react'
import useSWR from 'swr'
import { isProjectUnavailable } from '@Components/projects/projectApi'
import { loadModule } from '@Utils/ModuleApi'

// On a fresh visit or scope change, wait for the server to confirm access before showing any cached names or totals.
export function useBoardRead<T>(url: string | null, userId: string, canUseChannels: boolean, denied?: () => void) {
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const request = useSWR<T>(url ? [url, userId, canUseChannels] : null, ([path]: [string, string, boolean]) => loadModule<T>(path), {
    dedupingInterval: 0, keepPreviousData: false, shouldRetryOnError: false, revalidateOnMount: true,
    onSuccess: () => setConfirmed(url),
    onError: (error) => {
      if (isProjectUnavailable(error)) {
        setConfirmed(null)
        denied?.()
      }
    },
  })
  const data = url && confirmed === url && !isProjectUnavailable(request.error) ? request.data : undefined
  return { data, error: request.error, isValidating: request.isValidating, mutate: request.mutate }
}
