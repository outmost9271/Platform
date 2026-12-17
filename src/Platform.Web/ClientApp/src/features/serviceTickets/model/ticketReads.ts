import { readPhase } from '@Shared/utils/readPhase'
import type { TicketList } from '../api/serviceTicketsApi'

/** Clearing bypasses the debounce. Selection lookup is scoped to the resource, never to the search term. */
export function ticketChoiceKeys(url: string | null, value: string | null, term: string, debounced: string) {
  const waiting = !!term && term !== debounced
  const prefix = url && `${url}${url.includes('?') ? '&' : '?'}`
  return {
    waiting,
    key: prefix && !waiting ? `${prefix}${new URLSearchParams({ search: term })}` : null,
    selectedKey: prefix && value ? `${prefix}${new URLSearchParams({ selectedId: value })}` : null,
  }
}

/** Only a confirmed zero count is empty. A page can lose its rows between count and read. */
export function ticketListResult<T extends { total: number; items: unknown[] }>(
  current: T | undefined, { enabled, error, validating }: { enabled: boolean; error?: unknown; validating: boolean },
) {
  const missingRows = current && current.total > 0 && !current.items.length
  const data = missingRows ? undefined : current
  const phase = readPhase({ enabled, hasData: !!data, empty: data?.total === 0, error: error || missingRows, validating })
  return { data, phase }
}

/** SWR must only supply the requested key. A clamped response belongs to another page. */
export function ticketPageState({ enabled, page, response, error, validating, verified }: {
  enabled: boolean
  page: number
  response?: TicketList
  error?: unknown
  validating: boolean
  verified: boolean
}) {
  const current = enabled && response?.page === page ? response : undefined
  const { data, phase } = ticketListResult(current, { enabled, error, validating })
  // A cache hit can precede SWR's first validating frame. Never correct or scroll on that hit alone.
  const settled = enabled && verified && !validating && !error
  return {
    data,
    phase,
    correctedPage: settled && response && response.page !== page ? response.page : undefined,
    canRestore: settled && !!data,
  }
}
