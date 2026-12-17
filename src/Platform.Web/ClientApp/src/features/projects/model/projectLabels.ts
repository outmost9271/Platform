import { useTranslation } from 'react-i18next'
import type { Choice, StageDefinition } from '../api/projectApi'

/** Translate only for display: the server uses the original names as field and task identifiers. */
export function useStageText() {
  const { t } = useTranslation()
  return (name: string) => t(`projects.steps.${name}`, { defaultValue: name })
}

export const resolveUserName = (users: readonly Choice[], userId: string | null | undefined, fallback = '—'): string => {
  if (!userId) return fallback
  return users.find((user) => user.id === userId)?.name ?? fallback
}

export const getStageName = (stages: readonly StageDefinition[], stage: number, completedLabel: string): string => {
  if (stage === 6) return completedLabel
  return stages.find((item) => item.number === stage)?.name ?? `阶段 ${stage}`
}
