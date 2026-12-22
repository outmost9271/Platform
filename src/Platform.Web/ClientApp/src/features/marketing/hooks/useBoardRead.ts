import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'

type ReadOptions = { freshOnMount?: boolean; reload?: number; onDenied?: () => void }

// On a fresh visit or scope change, wait for the server to confirm access before showing any cached names or totals.
export function useBoardRead<T>(url: string | null, userId: string, canUseChannels: boolean, { freshOnMount, reload, onDenied }: ReadOptions = {}) {
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const request = useSWR<T>(url ? [url, userId, canUseChannels] : null, ([path]: [string, string, boolean]) => loadModule<T>(path), {
    dedupingInterval: 0, keepPreviousData: false, shouldRetryOnError: false, revalidateOnMount: !freshOnMount,
    onSuccess: () => setConfirmed(url),
    onError: (error) => {
      if (isResourceUnavailable(error)) {
        setConfirmed(null)
        onDenied?.()
      }
    },
  })
  // Both tabs use the same overview URL. Reusing an in-flight request would confirm access only on the unmounted tab.
  const { mutate } = request
  useEffect(() => {
    if (freshOnMount && url) void mutate()
  }, [freshOnMount, url, mutate, reload])
  const data = url && confirmed === url && !isResourceUnavailable(request.error) ? request.data : undefined
  return { data, error: request.error, isValidating: request.isValidating, mutate }
}
