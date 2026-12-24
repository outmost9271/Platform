import axios from 'axios'
import { loadModule, moduleMutationOptions } from '@Shared/api/moduleApi'

export const dailyReportsUrl = '/api/daily-reports'

export interface DailyReportUser {
  id: string
  name: string | null
}

export interface DailyReportDay {
  date: string
  submitted: boolean
}

export interface DailyReportRecord {
  version: number
  otherWork: string
  review: string
  tomorrow: string
  submittedAt: string | null
  updatedAt: string
}

export interface DailyReportFollowUp {
  id: string
  type: string
  customerId: string
  customerName: string
  projectId: string | null
  projectName: string | null
  contacts: string[]
  channels: string[]
  content: string
  nextPlan: string | null
  breakthroughAchieved: boolean | null
  createdAt: number
}

export interface DailyReportResponse {
  today: string
  date: string
  selfId: string
  userId: string
  users: DailyReportUser[]
  days: DailyReportDay[]
  report: DailyReportRecord | null
  followUps: DailyReportFollowUp[]
  canEdit: boolean
  requestToken: string
}

export interface DailyReportSaveRequest {
  userId: string
  date: string
  version: number
  otherWork: string
  review: string
  tomorrow: string
  submit: boolean
}

export interface DailyReportSaveResponse {
  report: DailyReportRecord
  canEdit: boolean
  followUps: DailyReportFollowUp[]
  today: string
}

export function dailyReportQueryUrl(params: { date: string; userId?: string; editing?: boolean }): string {
  const query = new URLSearchParams({ date: params.date })
  if (params.userId) query.set('userId', params.userId)
  if (params.editing) query.set('editing', 'true')
  return `${dailyReportsUrl}?${query.toString()}`
}

export function loadDailyReport(url: string): Promise<DailyReportResponse> {
  return loadModule<DailyReportResponse>(url)
}

export async function saveDailyReport(
  payload: DailyReportSaveRequest,
  requestToken: string,
): Promise<DailyReportSaveResponse> {
  const { data } = await axios.put<DailyReportSaveResponse>(
    dailyReportsUrl,
    payload,
    moduleMutationOptions(requestToken),
  )
  return data
}
