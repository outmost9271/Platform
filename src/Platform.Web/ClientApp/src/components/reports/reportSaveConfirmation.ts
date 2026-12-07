import type { ReportMode } from './reportModes'
import type { ReportEntry, ReportGoals } from './reportsApi'

export interface ReportSaveConfirmation {
  key: string
  mode: ReportMode
  period: string
  goals: ReportGoals
  sourceDate?: string
  report?: ReportEntry
}

/** Freeze the operation the user is reviewing; background refreshes must not change its payload or verb. */
export function captureReportSave(value: ReportSaveConfirmation): ReportSaveConfirmation {
  return {
    ...value,
    goals: { currentGoal: value.goals.currentGoal, nextGoal: value.goals.nextGoal },
    report: value.report ? { ...value.report, author: { ...value.report.author } } : undefined,
  }
}
