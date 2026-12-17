import useSWR from 'swr'
import { loadReports, reportAccessDenied, reportsUrl } from '../api/reportsApi'
import { useReportCalendar } from './useReportCalendar'

export function useReportWorkspace(userId: string | null, enabled: boolean, visibleYear?: number) {
  const { data, error, mutate, isValidating } = useSWR(
    enabled ? ([reportsUrl, userId, 'separate-follow-up-notice'] as const) : null,
    async ([url, owner]) => {
      try {
        const result = await loadReports(url)
        // A successful anonymous response is also a revocation for a signed-in workspace.
        return result.userId === owner ? result : null
      } catch (error) {
        if (reportAccessDenied(error)) return null
        throw error
      }
    },
    { keepPreviousData: false, refreshInterval: 60_000 }
  )
  const { calendar, clock, denied: calendarDenied, refreshCalendar } = useReportCalendar(userId, visibleYear)
  const denied = data === null || calendarDenied
  // The list also carries a server date. Never let a pre-midnight calendar move it backwards.
  const calibrated = clock && data && clock.today >= data.today ? clock : undefined
  const workspace = !denied && data?.userId === userId ? { ...data, today: calibrated?.today ?? data.today } : undefined
  return {
    workspace, calendar: calibrated ? calendar : undefined, clock: calibrated, error, denied, mutate, isValidating,
    refreshCalendar, calendarDenied,
  }
}
