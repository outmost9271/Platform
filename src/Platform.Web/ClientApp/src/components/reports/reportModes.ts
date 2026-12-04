export type ReportMode = 'daily' | 'weekly'
export type ReportListMode = ReportMode | 'all'

export function readReportListMode(value: string | null): ReportListMode {
  return value === 'weekly' || value === 'all' ? value : 'daily'
}

export const nextReportListMode: Record<ReportListMode, ReportListMode> = {
  daily: 'weekly',
  weekly: 'all',
  all: 'daily',
}

export const nextReportMode: Record<ReportMode, ReportMode> = {
  daily: 'weekly',
  weekly: 'daily',
}
