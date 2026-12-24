import type { ProjectEvent } from '../api/projectApi'

const factors = ['process', 'needs', 'decisionChain', 'recognition', 'competitors', 'partners'] as const
const strengths = ['relationship', 'technology', 'business'] as const
const strategy = ['risks', 'strategy', 'nextPlan'] as const
export const analysisSections = [
  [{ code: 'C', keys: ['coach'] }, { code: '6', keys: factors }],
  [{ code: '3', keys: strengths }, { code: '1', keys: ['decision'] }],
  [{ code: 'S', keys: strategy }],
] as const
export const analysisGroups = analysisSections.flat()
export const analysisRings = [
  { center: 'coach', segments: ['partners', 'process', 'needs', 'decisionChain', 'recognition', 'competitors'] },
  { center: 'decision', segments: ['technology', 'business', 'relationship'] },
  { center: null, segments: strategy },
] as const

export type AnalysisGroup = typeof analysisGroups[number]['code']
export type AnalysisKey = typeof analysisGroups[number]['keys'][number]
export type Answer = { text: string; achieved: boolean }
export type AnalysisDraft = Record<AnalysisKey, Answer>
type Revision = { updatedAt: string; updatedByName: string }
export type AnalysisRecord = {
  projectId: string
  version: number
  closed: boolean
  canEdit: boolean
  updatedAt: string | null
  updatedByName: string | null
  items: Partial<Record<AnalysisKey, Answer & Revision>>
  event?: ProjectEvent
}

export type ArchiveRef = { projectId: string; version: number }
export type ArchiveSnapshot = ArchiveRef & { time: number; userName: string; stage: number; name: string; items: AnalysisRecord['items'] }
export type AnalysisHistory = { archives: { version: number; time: number; goals: AnalysisKey[] }[] }

const keys = analysisGroups.flatMap<AnalysisKey>(({ keys }) => keys)
export const analysisLimit = 4000

export function analysisAnswer(text: string, achieved: boolean): Answer {
  return { text, achieved: achieved && !!text.trim() }
}

// Only the editable fields cross the write boundary, never the server's audit metadata.
export function analysisDraft(items: Partial<AnalysisDraft>): AnalysisDraft {
  const result = {} as AnalysisDraft
  for (const key of keys) {
    const item = items[key]
    result[key] = analysisAnswer(item?.text.trim() ?? '', item?.achieved ?? false)
  }
  return result
}

export function analysisChanged(draft: AnalysisDraft, items: Partial<AnalysisDraft>) {
  return keys.some(key => draft[key].text.trim() !== (items[key]?.text ?? '') || draft[key].achieved !== (items[key]?.achieved ?? false))
}

// A qualitative assessment, not the observed win rate on the project dashboard.
export function winOutlook(goals: readonly AnalysisKey[]) {
  const w = goals.includes('decision') ? 1 : 0
  const f = strengths.filter(key => goals.includes(key)).length
  const level = w && f >= 2 ? 'high' : !w && f < 2 ? 'low' : 'medium'
  return { score: `${w}W${f}F`, level } as const
}

export function analysisSummary(items: Partial<AnalysisDraft>) {
  const entered = keys.filter(key => items[key]?.text.trim())
  const goals = entered.filter(key => items[key]?.achieved)
  return { entered: entered.length, achieved: goals.length, total: keys.length, goals, ...winOutlook(goals) }
}
