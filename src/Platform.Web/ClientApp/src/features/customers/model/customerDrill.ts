export type RelatedTab = 'projects' | 'tickets'
export type DetailTab = RelatedTab | 'contacts' | 'follow-ups'

export const closedProjectStage = 7
const projectStages = Array.from({ length: closedProjectStage }, (_, i) => String(i + 1))

function validDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-02' || value > '9999-12-30') return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function customRange(from: string | null, to: string | null) {
  return validDate(from) && validDate(to) && from <= to ? { from, to } : undefined
}

function copyRange(source: URLSearchParams, target: URLSearchParams, start: string, end: string) {
  const range = customRange(source.get(start), source.get(end))
  if (range) {
    target.set(start, range.from)
    target.set(end, range.to)
  }
}

function copyChoice(source: URLSearchParams, target: URLSearchParams, key: string, choices: string[]) {
  const value = source.get(key)
  if (value && choices.includes(value)) target.set(key, value)
}

/** Visible conditions use the route's date names, even for tickets. */
export function customerDrillFilters(params: URLSearchParams, tab: string): URLSearchParams {
  const filters = new URLSearchParams()
  if (params.get('drill') !== '1' || !['contacts', 'projects', 'tickets', 'follow-ups'].includes(tab)) return filters
  copyRange(params, filters, 'from', 'to')
  if (tab === 'contacts') {
    copyChoice(params, filters, 'employment', ['employed', 'notEmployed', 'unknown', 'complete'])
  } else if (tab === 'projects') {
    copyChoice(params, filters, 'result', ['open', 'won', 'lost', 'invalid'])
    copyChoice(params, filters, 'stage', projectStages)
  } else if (tab === 'tickets') {
    copyChoice(params, filters, 'priority', ['P1', 'P2', 'P3', 'P4'])
    copyChoice(params, filters, 'status', ['active', 'completed'])
  }
  return filters
}

/** Only a manual visit (undefined) can report a global count. An all-time drill still returns {}. */
export function customerDrillRequest(params: URLSearchParams, tab: DetailTab): Record<string, string> | undefined {
  if (params.get('drill') !== '1') return
  const filters = Object.fromEntries(customerDrillFilters(params, tab))
  if (tab !== 'tickets' || !filters.from) return filters
  const { from, to, ...conditions } = filters
  return { startFrom: from, startTo: to, ...conditions }
}

/** Reapply this allowlist when reading history state; never accept a destination or identity from the query. */
export function customerOriginQuery(params: URLSearchParams, tab: RelatedTab): URLSearchParams {
  const query = new URLSearchParams()
  if (params.get('drill') === '1') {
    query.set('drill', '1')
    for (const [key, value] of customerDrillFilters(params, tab)) query.set(key, value)
  }
  copyChoice(params, query, 'period', ['year', 'quarter', 'month', 'custom'])
  if (query.get('period') === 'custom') copyRange(params, query, 'rangeStart', 'rangeEnd')
  return query
}
