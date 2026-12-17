import axios from 'axios'
import { moduleMutationOptions } from '@Shared/api/moduleApi'
import type { BoardScope, BoardView, DetailKind, DetailScope } from '../model/board'
import { amountCommand, planCommand, type Draft, type Period, type Plan, type PlanEntry, type PlanResponse } from '../model/plans'

export const plansUrl = '/api/marketing-plans'
export const entriesUrl = `${plansUrl}/entries`
export const boardUrl = `${plansUrl}/board`
export const planUrl = (period: Period) => `${plansUrl}?kind=${period.kind}&date=${period.start}`

export async function createEntry(period: Period, requestToken: string, amount: string) {
  const options = moduleMutationOptions(requestToken)
  if (period.kind === 'week') return (await axios.post<PlanEntry>(entriesUrl, { kind: period.kind, date: period.start }, options)).data
  const { id, version, opportunityCount, opportunityAmount } = (await axios.post<Plan>(plansUrl, amountCommand(period, amount), options)).data
  return { ...period, id, version, opportunityCount, opportunityAmount }
}

export async function savePlan(period: Period, { plan, requestToken }: PlanResponse, draft: Draft) {
  if (!plan) throw new Error('Expected an existing plan entry')
  return (await axios.put<Plan>(`${plansUrl}/${plan.id}`, planCommand(period, draft, plan.version), moduleMutationOptions(requestToken))).data
}

export function detailQuery(period: Period, target: DetailScope, dimension: DetailKind) {
  const params = new URLSearchParams({ kind: period.kind, date: period.start, scope: target.scope, dimension })
  if (target.scope === 'team') {
    params.set('groupId', target.groupId)
    if (target.memberId) params.set('memberId', target.memberId)
  }
  return `${boardUrl}/details?${params}`
}

export function boardQuery(period: Period, view: BoardView, scope: BoardScope | undefined, groupId: string, ids: string[]) {
  const params = new URLSearchParams({ kind: period.kind, date: period.start, scope: view })
  if (view === 'team') {
    if (!scope?.groups.some((group) => group.id === groupId)) return null
    params.set('groupId', groupId)
  } else if (view === 'custom') {
    const available = new Set(scope?.people.map((person) => person.id))
    if (!ids.length || !ids.every((id) => available.has(id))) return null
    params.set('ids', [...new Set(ids)].sort().join(','))
  }
  return `${boardUrl}?${params}`
}
