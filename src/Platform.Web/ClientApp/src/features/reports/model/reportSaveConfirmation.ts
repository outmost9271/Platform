import type { ReportMode } from './reportModes'
import type { ReportEntry, ReportGoals } from '../api/reportsApi'

export interface ReportSaveConfirmation {
  key: string
  mode: ReportMode
  period: string
  goals: ReportGoals
  sourceDate?: string
  report?: ReportEntry
}

/** Compare the writable record for the same author, mode and period, not refreshed author or follow-up text. */
export function reportConflict(original: ReportEntry | undefined, current: ReportEntry | undefined) {
  if (!original) return current ? 'already_exists' : undefined
  if (!current) return 'not_found'
  if (original.currentGoal !== current.currentGoal || original.nextGoal !== current.nextGoal ||
    original.sourceDate !== current.sourceDate) return 'changed'
  return undefined
}

/** Freeze the operation the user is reviewing; background refreshes must not change its payload or verb. */
export function captureReportSave(value: ReportSaveConfirmation): ReportSaveConfirmation {
  return {
    ...value,
    goals: { currentGoal: value.goals.currentGoal, nextGoal: value.goals.nextGoal },
    report: value.report ? { ...value.report, author: { ...value.report.author } } : undefined,
  }
}
