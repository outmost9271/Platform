import { loadProjectsData, projectsBaseUrl, writeProjects, type ProjectDetail, type ProjectFollowUp } from '../api/projectApi'

export { projectsBaseUrl }

export class ProjectFollowUpUnavailableError extends Error {
  override name = 'ProjectFollowUpUnavailableError'
}

function projectVersion(version: number | undefined) {
  if (version === undefined || !Number.isSafeInteger(version) || version < 1) throw new Error('Invalid project version')
  return version
}

export async function readProjectFollowUps(id: string, userId: string, isAdmin: boolean) {
  const project = await loadProjectsData<ProjectDetail>(`${projectsBaseUrl}/${encodeURIComponent(id)}`)
  if (project.id !== id || !Number.isInteger(project.stage) || project.stage < 1 || project.stage > 6) {
    throw new Error('Invalid project follow-up response')
  }
  if (project.stage === 6 || (!isAdmin && (!userId || project.ownerId !== userId))) {
    throw new ProjectFollowUpUnavailableError('Project is no longer writable')
  }
  return { version: projectVersion(project.version), items: project.content.followUps }
}

export async function addProjectFollowUp(
  id: string, version: number | undefined, { date, content, nextPlan }: Pick<ProjectFollowUp, 'date' | 'content' | 'nextPlan'>,
  requestToken: string
) {
  await writeProjects(`/${encodeURIComponent(id)}/follow-ups`, {
    version: projectVersion(version), date, content: content.trim(), nextPlan: nextPlan.trim(),
  }, requestToken)
}
