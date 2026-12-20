import axios from 'axios'
import { moduleMutationOptions } from '@Shared/api/moduleApi'
import type { DetailKind, DetailScope } from '../model/board'
import type { Review, ReviewInput } from '../model/review'
import { entryFromPlan, planCommand, type Draft, type Period, type Plan, type PlanEntry, type PlanResponse } from '../model/plans'

export const plansUrl = '/api/marketing-plans'
export const entriesUrl = `${plansUrl}/entries`
export const boardUrl = `${plansUrl}/board`
export const planUrl = (period: Period) => `${plansUrl}?kind=${period.kind}&date=${period.start}`

export async function createEntry(period: Period, requestToken: string, draft: Draft) {
  const options = moduleMutationOptions(requestToken)
  if (period.kind === 'week') return (await axios.post<PlanEntry>(entriesUrl, { kind: period.kind, date: period.start }, options)).data
  return entryFromPlan((await axios.post<Plan>(plansUrl, planCommand(period, draft), options)).data)
}

export async function savePlan(period: Period, { plan, requestToken }: PlanResponse, draft: Draft) {
  if (!plan) throw new Error('Expected an existing plan entry')
  return (await axios.put<Plan>(`${plansUrl}/${plan.id}`, planCommand(period, draft, plan.version), moduleMutationOptions(requestToken))).data
}

export const reviewUrl = (id: string) => `${plansUrl}/${id}/review`

export async function closePlan(id: string, input: ReviewInput, token: string) {
  return (await axios.post<Review>(reviewUrl(id), input, moduleMutationOptions(token))).data
}

export function detailQuery(period: Period, target: DetailScope, dimension: DetailKind) {
  const params = new URLSearchParams({ kind: period.kind, date: period.start, scope: target.scope, dimension })
  if (target.scope === 'team') {
    params.set('groupId', target.groupId)
    if (target.memberId) params.set('memberId', target.memberId)
  }
  return `${boardUrl}/details?${params}`
}

export function boardQuery(week: Period, groupId?: string) {
  const params = new URLSearchParams({ date: week.start })
  if (groupId) params.set('groupId', groupId)
  return `${boardUrl}/overview?${params}`
}
