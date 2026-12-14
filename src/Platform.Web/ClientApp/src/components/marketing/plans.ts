import axios from 'axios'
import dayjs from 'dayjs'
import { validOpportunityAmount } from '@Components/projects/workflow'
import { getReportWeek } from '@Components/reports/reportDates'
import { moduleMutationOptions } from '@Utils/ModuleApi'

export const plansUrl = '/api/marketing-plans'
export type PlanKind = 'week' | 'month'
export type TargetType = 'project' | 'channel'
export type Period = { kind: PlanKind; start: string; end: string }
export type Target = { id: string; name: string; amount?: number; deleted?: boolean }
export type Option = Target & { code: string; amount: number }
export type Task = { title: string; completed: boolean }
export type Plan = Period & {
  id: string
  version: number
  opportunityCount: number
  opportunityAmount: number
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

// Only restore known workspaces and period values, never an arbitrary return URL.
export function planReturn(source?: { workspace: string; kind: string; start: string }) {
  if (!source || !validDate(source.start) || !['week', 'month'].includes(source.kind)) return
  const prefix = source.workspace === '/marketing' ? '/marketing?tab=weekly-monthly&'
    : source.workspace === '/projects/plans' ? '/projects/plans?' : null
  if (prefix) return `${prefix}kind=${source.kind}&date=${source.start}`
}

export function periodFor(kind: PlanKind, date: string): Period {
  if (kind === 'week') return { kind, ...getReportWeek(date) }
  const month = dayjs(date)
  return { kind, start: month.startOf('month').format(iso), end: month.endOf('month').format(iso) }
}

export function shiftDate(kind: PlanKind, date: string, by: number) {
  return dayjs(date).add(by, kind).format(iso)
}

export function initialDraft(plan: Plan | null): Draft {
  return {
    count: plan ? String(plan.opportunityCount) : '',
    amount: plan ? String(plan.opportunityAmount) : '',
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

export async function savePlan(period: Period, { plan, requestToken }: PlanResponse, draft: Draft) {
  const command = planCommand(period, draft, plan?.version)
  const options = moduleMutationOptions(requestToken)
  return (plan ? await axios.put<Plan>(`${plansUrl}/${plan.id}`, command, options)
    : await axios.post<Plan>(plansUrl, command, options)).data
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
