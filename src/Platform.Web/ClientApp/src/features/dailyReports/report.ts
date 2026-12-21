import axios from 'axios'
import dayjs from 'dayjs'
import { moduleMutationOptions } from '@Shared/api/moduleApi'
import { isUuid } from '@Shared/utils/uuid'

export type ReportText = { otherWork: string; review: string; tomorrow: string }
export type Report = ReportText & { version: number; submittedAt: string | null; updatedAt: string }
export type FollowUp = {
  id: string
  type: 'opportunitySource' | 'keyContactBreakthrough' | 'project'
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
export type DailyView = {
  selfId: string
  userId: string
  date: string
  today: string
  users: { id: string; name: string }[]
  days: { date: string; submitted: boolean }[]
  report: Report | null
  followUps: FollowUp[]
  canEdit: boolean
  requestToken: string
}
export type Selection = { date: string; userId: string }
export const emptyText: ReportText = { otherWork: '', review: '', tomorrow: '' }
export const maxLength = 4000
const path = '/api/daily-reports'

export function selectedReport(params: URLSearchParams, today: string, owner: string): Selection {
  const date = params.get('date')
  const user = params.get('userId')
  return {
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= '0001-01-02' && date <= today && dayjs(date).format('YYYY-MM-DD') === date ? date : today,
    userId: user && isUuid(user) ? user.toLowerCase() : owner,
  }
}

export function reportLocation(params: URLSearchParams, selection: Selection, owner: string) {
  const next = new URLSearchParams(params)
  next.set('date', selection.date)
  if (selection.userId === owner) next.delete('userId')
  else next.set('userId', selection.userId)
  return next
}

export function changed(input: ReportText, saved: Report | null) {
  const original = saved ?? emptyText
  return input.otherWork !== original.otherWork || input.review !== original.review || input.tomorrow !== original.tomorrow
}

export async function readReport(selection: Selection, editing: boolean, signal: AbortSignal) {
  const params = { ...selection, editing: editing || undefined }
  return (await axios.get<DailyView>(path, { params, signal })).data
}

type Receipt = Pick<DailyView, 'today' | 'canEdit' | 'followUps'> & { report: Report }

export async function saveReport(view: DailyView, input: ReportText, submit: boolean) {
  const { date, userId, requestToken } = view
  const body = { date, userId, version: view.report?.version ?? 0, submit,
    otherWork: input.otherWork, review: input.review, tomorrow: input.tomorrow }
  const { data } = await axios.put<Receipt>(path, body, moduleMutationOptions(requestToken))
  return {
    ...view, ...data,
    followUps: submit ? data.followUps : view.followUps,
    days: [...view.days.filter((item) => item.date !== date), { date, submitted: !!data.report.submittedAt }],
  }
}
