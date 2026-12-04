import { dailyReportExamplesThrough, type DailyReportEntry } from './dailyReportExamples'
import type { ReportListMode } from './reportModes'
import { weeklyReportExamples } from './weeklyReportExamples'

export type DisplayReport = DailyReportEntry & { weekStart?: string }

export function reportEntriesThrough(mode: ReportListMode, today: string): readonly DisplayReport[] {
  if (mode === 'daily') return dailyReportExamplesThrough(today)

  const weekly = weeklyReportExamples.filter((report) => report.date <= today)
  if (mode === 'weekly') return weekly

  return [...dailyReportExamplesThrough(today), ...weekly].sort((a, b) => b.date.localeCompare(a.date))
}
