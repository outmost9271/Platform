import axios from 'axios'
import { loadModule, moduleMutationOptions } from '@Shared/api/moduleApi'
import type { Member, Row, Stage, View, Workspace } from './model'

const endpoint = '/api/performance'

export function performanceQuery(month: string, view: View, groupId?: string | null) {
  const params = new URLSearchParams({ month, view })
  if (groupId) params.set('groupId', groupId)
  return params.toString()
}

export const readPerformance = (query: string) => loadModule<Workspace>(`${endpoint}?${query}`)

export type Command =
  | { type: 'create'; copyPrevious: boolean }
  | { type: 'save'; member: Member; rows: Row[] }
  | { type: 'submit' | 'withdraw'; stage: Stage }

export async function writePerformance(month: string, data: Workspace, command: Command) {
  if (!data.groupId) throw new Error('未选择绩效组')
  const path = `${endpoint}/${encodeURIComponent(data.groupId)}/${month}`
  const options = moduleMutationOptions(data.requestToken)
  if (command.type === 'create') {
    return (await axios.post<Workspace>(`${path}/create`, { copyPrevious: command.copyPrevious }, options)).data
  }
  if (!data.cycle) throw new Error('尚未创建绩效表')
  const { version } = data.cycle
  switch (command.type) {
    case 'save': {
      // Send the exact rows fetched with this version, not a normalized copy of the form.
      const { id, rows: baseRows } = command.member
      return (await axios.put<Workspace>(`${path}/members/${encodeURIComponent(id)}`, {
        version, baseRows, rows: command.rows,
      }, options)).data
    }
    case 'submit':
      return (await axios.post<Workspace>(`${path}/submit`, { version, stage: command.stage }, options)).data
    case 'withdraw':
      return (await axios.post<Workspace>(`${path}/withdraw`, {
        version, stage: command.stage, clearResults: command.stage === 'plan',
      }, options)).data
  }
}
