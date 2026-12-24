import { loadProjectsData, projectsBaseUrl, writeProjects } from './projectApi'
import { analysisDraft, type AnalysisDraft, type AnalysisRecord, type ArchiveRef, type ArchiveSnapshot, type AnalysisHistory } from '../model/analysis'

function checkedRecord(record: AnalysisRecord, id: string, after?: number) {
  if (record?.projectId !== id || !Number.isSafeInteger(record.version) || !record.items ||
    typeof record.closed !== 'boolean' || typeof record.canEdit !== 'boolean' ||
    (after != null && (record.version < after || (record.version === after && !record.closed && record.canEdit)))) {
    throw new Error('Missing or stale project analysis')
  }
  return record
}

export async function readAnalysis(projectId: string, after?: number) {
  const latest = await loadProjectsData<AnalysisRecord>(`${projectsBaseUrl}/${projectId}/analysis`)
  // Closure locks the analysis without incrementing its independent version.
  return checkedRecord(latest, projectId, after)
}

export async function saveAnalysis(record: AnalysisRecord, items: Partial<AnalysisDraft>, token: string, archive: boolean) {
  const { projectId, version } = record
  const saved = await writeProjects<AnalysisRecord>(`/${projectId}/analysis`, { version, items: analysisDraft(items), archive }, token, 'put')
  return checkedRecord(saved, projectId, version)
}

export function readHistory(projectId: string) {
  return loadProjectsData<AnalysisHistory>(`${projectsBaseUrl}/${projectId}/analysis/history`)
}

export async function readArchive({ projectId, version }: ArchiveRef) {
  const snapshot = await loadProjectsData<ArchiveSnapshot>(`${projectsBaseUrl}/${projectId}/analysis/archives/${version}`)
  if (snapshot?.projectId !== projectId || snapshot.version !== version || !snapshot.items) throw new Error('Mismatched analysis archive')
  return snapshot
}
