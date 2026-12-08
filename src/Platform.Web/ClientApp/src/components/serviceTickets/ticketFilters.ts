export const uuidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
export const isTicketId = (value: string) => uuidPattern.test(value) && value !== '00000000-0000-0000-0000-000000000000'
export const isBusinessDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-02') return false
  const [year, month, day] = value.split('-').map(Number)
  const february = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28
  return month >= 1 && month <= 12 && day >= 1 && day <= [31, february, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
}

export function readTicketFilters(params: URLSearchParams) {
  const status = params.get('status') ?? ''
  const priority = params.get('priority') ?? ''
  const product = params.get('productLineId') ?? ''
  const from = params.get('startFrom') ?? ''
  const to = params.get('startTo') ?? ''
  const page = params.get('page') ?? ''
  return {
    q: (params.get('q') ?? '').trim().slice(0, 120),
    status: ['active', 'completed'].includes(status) ? status : '',
    priority: /^P[1-4]$/.test(priority) ? priority : '',
    productLineId: isTicketId(product) ? product.toLowerCase() : '',
    startFrom: isBusinessDate(from) ? from : '',
    startTo: isBusinessDate(to) ? to : '',
    page: /^[1-9]\d*$/.test(page) && Number(page) <= 2147483647 ? Number(page) : 1,
  }
}

export type TicketFilters = ReturnType<typeof readTicketFilters>
export const writeTicketFilters = (filters: TicketFilters, includeSection = false) => {
  const params = new URLSearchParams(includeSection ? { section: 'service-tickets' } : {})
  for (const [key, value] of Object.entries(filters)) {
    if (value && (key !== 'page' || value !== 1)) params.set(key, String(value))
  }
  return params
}
export const invalidRange = ({ startFrom, startTo }: TicketFilters) => Boolean(startFrom && startTo && startFrom > startTo)
