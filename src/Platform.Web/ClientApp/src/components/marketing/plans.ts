import axios from 'axios'
import dayjs from 'dayjs'
import { validOpportunityAmount } from '@Components/projects/workflow'
import { getReportWeek } from '@Components/reports/reportDates'
import { moduleMutationOptions } from '@Utils/ModuleApi'

export const plansUrl = '/api/marketing-plans'
export const entriesUrl = `${plansUrl}/entries`
export type PlanKind = 'week' | 'month'
export type TargetType = 'project' | 'channel'
export type Period = { kind: PlanKind; start: string; end: string }
export type Target = { id: string; name: string; amount?: number; deleted?: boolean }
export type Option = Target & { code: string; amount: number }
export type Task = { title: string; completed: boolean }
export type PlanEntry = Period & {
  id: string
  version: number
  opportunityCount: number
  opportunityAmount: number
}
export type PlanListResponse = { requestToken: string; items: PlanEntry[] }
export type Plan = PlanEntry & {
  opportunities: { id: string; name: string; amount: number; date: string }[]
  projects: (Target & { amount: number; followUpDate: string | null })[]
  channels: (Target & { deleted: boolean; followUpDate: string | null })[]
  tasks: Task[]
}
export type PlanResponse = { requestToken: string; plan: Plan | null }
export type Draft = {
  count: string
  amount: string
  projects: Target[]
  channels: Target[]
  tasks: Task[]
}

const iso = 'YYYY-MM-DD'
export function validDate(date: string | null): date is string {
  return Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(date) && dayjs(date).format(iso) === date)
}

export const planListPath = (workspace: string) => workspace === '/marketing' ? '/marketing?tab=weekly-monthly' : '/projects/plans'

export function entryPath(workspace: string, { kind, start }: Pick<Period, 'kind' | 'start'>, create = false) {
  const list = planListPath(workspace)
  return `${list}${list.includes('?') ? '&' : '?'}${create ? 'create' : 'kind'}=${kind}&date=${start}`
}

export const planUrl = (period: Period) => `${plansUrl}?kind=${period.kind}&date=${period.start}`

// Only restore known workspaces and period values, never an arbitrary return URL.
export function planReturn(source?: { workspace: string; kind: string; start: string }) {
  if (!source || !validDate(source.start) || (source.kind !== 'week' && source.kind !== 'month')) return
  if (source.workspace !== '/marketing' && source.workspace !== '/projects/plans') return
  return entryPath(source.workspace, { kind: source.kind, start: source.start })
}

export function periodFor(kind: PlanKind, date: string): Period {
  if (kind === 'week') return { kind, ...getReportWeek(date) }
  const month = dayjs(date)
  return { kind, start: month.startOf('month').format(iso), end: month.endOf('month').format(iso) }
}

export function shiftDate(kind: PlanKind, date: string, by: number) {
  return dayjs(date).add(by, kind).format(iso)
}

// Version zero reserves the period only. An explicitly saved pair of zero goals is different.
export const needsInput = (entry: PlanEntry) => entry.version === 0

export function initialDraft(plan: Plan | null): Draft {
  const filled = plan && !needsInput(plan)
  return {
    count: filled ? String(plan.opportunityCount) : '',
    amount: filled ? String(plan.opportunityAmount) : '',
    projects: plan?.projects ?? [], channels: plan?.channels ?? [], tasks: plan?.tasks ?? [],
  }
}

export function validateDraft(draft: Draft) {
  return {
    count: !/^\d+$/.test(draft.count) || Number(draft.count) > 999999,
    amount: !validOpportunityAmount(draft.amount),
    tasks: draft.tasks.map(({ title }) => !title.trim() || title.trim().length > 200),
  }
}

// Do not send derived amounts or completion flags for projects and channels.
export function planCommand(period: Period, draft: Draft, version?: number) {
  return {
    kind: period.kind, date: period.start, version,
    opportunityCount: Number(draft.count), opportunityAmount: Number(draft.amount),
    projectIds: draft.projects.map(({ id }) => id), channelIds: draft.channels.map(({ id }) => id),
    tasks: draft.tasks.map(({ title, completed }) => ({ title: title.trim(), completed })),
  }
}

export async function createEntry(period: Period, requestToken: string) {
  return (await axios.post<PlanEntry>(entriesUrl, { kind: period.kind, date: period.start }, moduleMutationOptions(requestToken))).data
}

export async function savePlan(period: Period, { plan, requestToken }: PlanResponse, draft: Draft) {
  if (!plan) throw new Error('Expected an existing plan entry')
  return (await axios.put<Plan>(`${plansUrl}/${plan.id}`, planCommand(period, draft, plan.version), moduleMutationOptions(requestToken))).data
}

export const sumAmounts = (items: readonly Target[]) =>
  items.reduce((cents, item) => cents + Math.round((item.amount ?? 0) * 100), 0) / 100

export function planTotals(plan: Plan) {
  const completed = plan.projects.filter((project) => project.followUpDate)
  return {
    opportunities: { count: plan.opportunities.length, goal: plan.opportunityCount,
      amount: sumAmounts(plan.opportunities), amountGoal: plan.opportunityAmount },
    projects: { count: completed.length, goal: plan.projects.length,
      amount: sumAmounts(completed), amountGoal: sumAmounts(plan.projects) },
    channels: { count: plan.channels.filter((channel) => channel.followUpDate).length, goal: plan.channels.length },
    tasks: { count: plan.tasks.filter((task) => task.completed).length, goal: plan.tasks.length },
  }
}
