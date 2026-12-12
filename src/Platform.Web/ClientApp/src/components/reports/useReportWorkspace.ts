import useSWR from 'swr'
import { loadReports, reportsUrl } from './reportsApi'
import { useReportCalendar } from './useReportCalendar'

export function useReportWorkspace(userId: string | null, enabled: boolean, visibleYear?: number) {
  const { data, error, mutate } = useSWR(
    // Older persisted workspaces did not distinguish system notices from report text.
    enabled ? ([reportsUrl, userId, 'separate-follow-up-notice'] as const) : null,
    ([url]) => loadReports(url),
    { refreshInterval: 60_000 }
  )
  const { calendar, clock } = useReportCalendar(userId, visibleYear)
  const workspace = data?.userId === userId ? { ...data, today: clock?.today ?? data.today } : undefined
  return { workspace, calendar, clock, error, mutate }
}
