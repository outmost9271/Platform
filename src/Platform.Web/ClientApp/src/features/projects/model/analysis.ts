import type { ProjectEvent } from '../api/projectApi'

export const analysisDimensions = [
  { code: 'C', keys: ['coach'] },
  { code: '6', keys: ['process', 'needs', 'decisionChain', 'recognition', 'competitors', 'partners'] },
  { code: '3', keys: ['relationship', 'technology', 'business'] },
  { code: '1', keys: ['decision'] },
] as const
export const strategyKeys = ['risks', 'strategy', 'nextPlan'] as const
export const analysisGroups = [...analysisDimensions, { code: 'S', keys: strategyKeys }] as const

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

export function analysisSummary(items: Partial<AnalysisDraft>) {
  const counts: Record<AnalysisGroup, number> = { C: 0, 6: 0, 3: 0, 1: 0, S: 0 }
  let entered = 0
  let achieved = 0
  for (const { code, keys } of analysisGroups) {
    for (const key of keys) {
      const item = items[key]
      if (!item?.text.trim()) continue
      entered++
      if (item.achieved) {
        counts[code]++
        achieved++
      }
    }
  }
  return { counts, entered, achieved, total: keys.length, score: `${counts[1]}W${counts[3]}F` }
}
