import axios from 'axios'
import type { ReportMode } from '../model/reportModes'

export interface ReportGoals {
  currentGoal: string
  nextGoal: string
}

interface ReportAuthor {
  id: string
  name: string
  position: string
  avatarUrl: string | null
}

interface ReportDetails {
  author: ReportAuthor
  sourceDate?: string | null
  followUp?: string | null
}

export interface DailyReportEntry extends ReportDetails {
  date: string
  todayGoal: string
  tomorrowGoal: string
}

export interface WeeklyReportEntry extends ReportDetails {
  weekStart: string
  weekEnd: string
  thisWeekGoal: string
  nextWeekGoal: string
}

export interface ReportEntry extends ReportGoals, ReportDetails {
  mode: ReportMode
  date: string
  endDate: string
}

export interface ReportsWorkspaceData {
  today: string
  userId: string | null
  requestToken: string | null
  followUp?: string
  followUpPending: boolean
  reports: ReportEntry[]
}

type ReportsResponse = Omit<ReportsWorkspaceData, 'reports' | 'followUpPending'> & {
  dailyReports: DailyReportEntry[]
  weeklyReports: WeeklyReportEntry[]
}

export const reportsUrl = '/api/reports'
export const maxGoalLength = 4000

export function reportAccessDenied(error: unknown) {
  const status = axios.isAxiosError(error)
    ? error.response?.status ?? error.status
    : error && typeof error === 'object' && 'status' in error ? error.status : undefined
  return status === 401 || status === 403
}

// Only the exact workspace notice from ReportsController is a placeholder, never a report's own text.
const followUpNotice = '跟进内容将在相关业务模块接入后自动引用。'

const fromDaily = ({ date, todayGoal, tomorrowGoal, author, sourceDate, followUp }: DailyReportEntry): ReportEntry => ({
  mode: 'daily',
  date,
  endDate: date,
  currentGoal: todayGoal,
  nextGoal: tomorrowGoal,
  author,
  sourceDate,
  followUp,
})
const fromWeekly = ({
  weekStart,
  weekEnd,
  thisWeekGoal,
  nextWeekGoal,
  author,
  sourceDate,
  followUp,
}: WeeklyReportEntry): ReportEntry => ({
  mode: 'weekly',
  date: weekStart,
  endDate: weekEnd,
  currentGoal: thisWeekGoal,
  nextGoal: nextWeekGoal,
  author,
  sourceDate,
  followUp,
})

export const compareReports = (a: ReportEntry, b: ReportEntry) =>
  b.endDate.localeCompare(a.endDate) || a.mode.localeCompare(b.mode) || a.author.id.localeCompare(b.author.id)

export async function loadReports(url: string): Promise<ReportsWorkspaceData> {
  const { dailyReports, weeklyReports, followUp, ...workspace } = (await axios.get<ReportsResponse>(url)).data
  const followUpPending = followUp?.trim() === followUpNotice
  return {
    ...workspace,
    followUpPending,
    followUp: followUpPending ? undefined : followUp,
    reports: [...dailyReports.map(fromDaily), ...weeklyReports.map(fromWeekly)].sort(compareReports),
  }
}

const mutationOptions = (requestToken: string) => ({ headers: { 'X-CSRF-TOKEN': requestToken } })
const reportUrl = (report: ReportEntry) => `${reportsUrl}/${report.mode}/${report.author.id}/${report.date}`
const dailyGoals = ({ currentGoal, nextGoal }: ReportGoals) => ({ todayGoal: currentGoal, tomorrowGoal: nextGoal })
const weeklyGoals = ({ currentGoal, nextGoal }: ReportGoals) => ({ thisWeekGoal: currentGoal, nextWeekGoal: nextGoal })

export async function submitReport(
  mode: ReportMode,
  date: string,
  goals: ReportGoals,
  requestToken: string,
  sourceDate?: string
) {
  const options = mutationOptions(requestToken)
  if (mode === 'weekly') {
    const response = await axios.post<WeeklyReportEntry>(
      `${reportsUrl}/weekly`,
      { weekStart: date, ...weeklyGoals(goals), ...(sourceDate ? { sourceDate } : {}) },
      options
    )
    return fromWeekly(response.data)
  }
  const response = await axios.post<DailyReportEntry>(
    `${reportsUrl}/daily`,
    { date, ...dailyGoals(goals), ...(sourceDate ? { sourceDate } : {}) },
    options
  )
  return fromDaily(response.data)
}

export async function editReport(report: ReportEntry, goals: ReportGoals, requestToken: string) {
  const url = reportUrl(report)
  const options = mutationOptions(requestToken)
  return report.mode === 'weekly'
    ? fromWeekly((await axios.put<WeeklyReportEntry>(url, weeklyGoals(goals), options)).data)
    : fromDaily((await axios.put<DailyReportEntry>(url, dailyGoals(goals), options)).data)
}

export async function deleteReport(report: ReportEntry, requestToken: string) {
  await axios.delete(reportUrl(report), mutationOptions(requestToken))
}
