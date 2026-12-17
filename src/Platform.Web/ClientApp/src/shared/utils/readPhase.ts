/** `empty` refers to a successful result for this exact query, never to a missing response. */
export function readPhase({
  enabled = true,
  hasData,
  empty,
  error,
  validating,
}: {
  enabled?: boolean
  hasData: boolean
  empty: boolean
  error?: unknown
  validating?: boolean
}) {
  if (!enabled) return 'idle'
  if (!hasData) return error ? 'failed' : 'pending'
  if (error) return 'stale'
  if (validating) return empty ? 'refreshing-empty' : 'refreshing'
  return empty ? 'empty' : 'ready'
}
