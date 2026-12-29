import axios from 'axios'
import { moduleMutationOptions } from '@Shared/api/moduleApi'

export const groupsUrl = '/api/admin/performance-groups'

export interface PerformanceGroup {
  id: string
  name: string
  leaderId: string
  memberIds: string[]
  reviewerIds: string[]
  version: number
}

export interface GroupDirectory {
  requestToken: string
  users: { id: string; name: string; userName: string }[]
  groups: PerformanceGroup[]
}

export async function saveGroup(input: Omit<PerformanceGroup, 'id' | 'version'>, token: string, original?: PerformanceGroup) {
  const options = moduleMutationOptions(token)
  type Saved = Pick<PerformanceGroup, 'id' | 'version'>
  const { data } = original
    ? await axios.put<Saved>(`${groupsUrl}/${original.id}`, { ...input, version: original.version }, options)
    : await axios.post<Saved>(groupsUrl, input, options)
  return { ...input, id: data.id, version: data.version }
}
