import { isConflictError } from '@Shared/api/httpError'
import { loadProjectsData, projectsBaseUrl, writeProjects, type ProjectDetail, type ProjectFollowUpOptions } from '../api/projectApi'
import { projectFollowUpPayload, type ProjectFollowUpDraft } from '../model/projectFollowUps'

export { projectsBaseUrl }
export type { ProjectFollowUpOptions, ProjectFollowUpPeople } from '../api/projectApi'
export type { ProjectFollowUpDraft }

export class ProjectFollowUpUnavailableError extends Error {
  override name = 'ProjectFollowUpUnavailableError'
}

export class ProjectFollowUpVersionError extends Error {
  override name = 'ProjectFollowUpVersionError'
  readonly staleVersion: number
  constructor(version: number) {
    super('Project changed while loading follow-up options')
    this.staleVersion = version
  }
}

export async function readProjectFollowUpOptions(id: string, version: number, canReadChannels: boolean) {
  const options = await loadProjectsData<ProjectFollowUpOptions>(`${projectsBaseUrl}/${encodeURIComponent(id)}/follow-up-options`).catch((error) => {
    if (isConflictError(error)) throw new ProjectFollowUpVersionError(version)
    throw error
  })
  if (!Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(options.version) || options.version < version ||
    !Array.isArray(options.contacts) || (options.channels !== null && (!Array.isArray(options.channels) ||
      options.channels.some((channel) => !Array.isArray(channel.contacts))))) {
    throw new Error('Invalid project follow-up options')
  }
  if (options.version !== version) throw new ProjectFollowUpVersionError(version)
  return canReadChannels ? options : { ...options, channels: null }
}

export async function readProjectFollowUps(id: string, userId: string, isAdmin: boolean, canReadChannels: boolean) {
  const project = await loadProjectsData<ProjectDetail>(`${projectsBaseUrl}/${encodeURIComponent(id)}`)
  if (project.id !== id || !Number.isInteger(project.stage) || project.stage < 1 || project.stage > 6) {
    throw new Error('Invalid project follow-up response')
  }
  if (project.stage === 6 || (!isAdmin && (!userId || project.ownerId !== userId))) {
    throw new ProjectFollowUpUnavailableError('Project is no longer writable')
  }
  const options = await readProjectFollowUpOptions(id, project.version, canReadChannels && project.channels !== null)
  const items = options.channels === null ? project.content.followUps.map((item) => ({ ...item, channels: null })) : project.content.followUps
  return { options, items }
}

export function addProjectFollowUp(id: string, draft: ProjectFollowUpDraft, options: ProjectFollowUpOptions, requestToken: string) {
  return writeProjects<ProjectDetail>(`/${encodeURIComponent(id)}/follow-ups`, projectFollowUpPayload(draft, options), requestToken)
}
