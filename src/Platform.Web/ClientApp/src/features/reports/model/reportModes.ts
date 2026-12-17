export type ReportMode = 'daily' | 'weekly'
export type ReportListMode = ReportMode | 'all'

export function readReportListMode(value: string | null): ReportListMode {
  return value === 'weekly' || value === 'all' ? value : 'daily'
}

export const nextReportMode: Record<ReportMode, ReportMode> = {
  daily: 'weekly',
  weekly: 'daily',
}
