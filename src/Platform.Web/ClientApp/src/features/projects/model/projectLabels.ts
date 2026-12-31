import { useTranslation } from 'react-i18next'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useLanguage } from '@Shared/i18n/I18n'
import { formatMoney } from '@Shared/utils/currency'
import type { Choice, ProjectQuote, ProjectStatus, ProjectSummary, ProjectType, QuoteStatus, StageDefinition } from '../api/projectApi'
import { closedStage } from './workflow'

export const formatOpportunityAmount = (value: number) => Number.isFinite(value) ? formatMoney(value) : '—'

export function projectContactsLabel(
  { contacts, contactsUnknown }: Pick<ProjectSummary, 'contacts' | 'contactsUnknown'>, text: (zh: string, en: string) => string,
) {
  return contactsUnknown ? text('未知', 'Unknown') : contacts.map(({ name }) => name).join(text('、', ', ')) || '—'
}

export function useProjectResults(): Record<string, string> {
  const { language, locale } = useLanguage()
  if (language === 'zh-TW') return { open: '進行中', won: '贏單', lost: '輸單', invalid: '無效' }
  if (locale === 'zh') return { open: '进行中', won: '赢单', lost: '输单', invalid: '无效' }
  return { open: 'Open', won: 'Won', lost: 'Lost', invalid: 'Invalid' }
}

export function quoteSubmitterLabel({ submittedBy, submittedByName }: ProjectQuote) {
  return submittedBy === null ? '—' : submittedByName || '—'
}

export function useQuoteLabels(): Record<QuoteStatus, [string, string]> {
  const text = useBilingualText()
  return {
    draft: [text('编制中', 'In preparation'), 'gray'],
    pending: [text('审批中', 'In review'), 'blue'],
    approved: [text('已通过', 'Approved'), 'teal'],
    rejected: [text('已驳回', 'Rejected'), 'red'],
    withdrawn: [text('已撤回', 'Withdrawn'), 'orange'],
  }
}

export function useProjectLabels() {
  const text = useBilingualText()
  const statuses: Record<ProjectStatus, string> = {
    committed: text('必签', 'Committed'),
    sprint: text('冲刺', 'Stretch'),
    highRisk: text('高风险', 'High risk'),
  }
  const types: Record<ProjectType, string> = {
    initialContact: text('接触类', 'Initial contact'),
    other: text('其他', 'Other'),
    under100k: text('10W以下', 'Under CNY 100,000'),
    renewal: text('续费', 'Renewal'),
  }
  const lowRisk = text('低风险', 'Low risk')
  function statusLabel({ projectStatus, isLowRisk }: Pick<ProjectSummary, 'projectStatus' | 'isLowRisk'>) {
    return projectStatus === 'sprint' && isLowRisk ? `${statuses.sprint} · ${lowRisk}` : statuses[projectStatus]
  }
  return { statuses, types, lowRisk, statusLabel }
}

/** Translate only for display: the server uses the original names as field and task identifiers. */
export function useStageText() {
  const { t } = useTranslation()
  return (name: string) => t(`projects.steps.${name}`, { defaultValue: name })
}

export function useStageFieldLabel() {
  const text = useBilingualText()
  const stageText = useStageText()
  const labels: Record<string, string> = {
    客户需求: text('客户需求', 'Customer needs'),
    预算或资金情况: text('预算或资金情况', 'Budget or funding'),
    项目结果: text('项目结果', 'Outcome'),
    完结日期: text('完结日期', 'Closing date'),
  }
  return (name: string) => labels[name] ?? stageText(name)
}

export const resolveUserName = (users: readonly Choice[], userId: string | null | undefined, fallback = '—'): string => {
  if (!userId) return fallback
  return users.find((user) => user.id === userId)?.name ?? fallback
}

export const getStageName = (stages: readonly StageDefinition[], stage: number, completedLabel: string): string => {
  if (stage === closedStage) return completedLabel
  return stages.find((item) => item.number === stage)?.name ?? `阶段 ${stage}`
}
