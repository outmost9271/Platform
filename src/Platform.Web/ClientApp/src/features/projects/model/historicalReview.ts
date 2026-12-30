import { validRangeDay } from '@Shared/utils/dateRanges'
import type { ProjectResult } from '../api/projectApi'
import { computeGrossProfit } from './quoteMath'
import { decimal } from './quotePricing'
import { closedStage } from './workflow'

export interface HistoricalReviewItem {
  projectId: string
  code: string
  name: string
  customerName: string
  version: number
  stage: number
  result: ProjectResult
  createdDate: string
  completedDate: string | null
  quoteId: string | null
  total: number | null
  costTotal: number | null
  note: string
}

export function historicalDraft(item: HistoricalReviewItem) {
  return {
    item, selected: false,
    total: item.total?.toString() ?? '',
    costTotal: item.costTotal?.toString() ?? '',
    completedDate: item.stage === closedStage ? item.completedDate : null,
  }
}

export type HistoricalDraft = ReturnType<typeof historicalDraft>

export function historicalEdited(row: HistoricalDraft) {
  const initial = historicalDraft(row.item)
  return row.total !== initial.total || row.costTotal !== initial.costTotal || row.completedDate !== initial.completedDate
}

function amount(raw: string, minimum: number) {
  const value = decimal(raw, 2)
  return value !== null && value >= minimum && value <= 1_000_000_000_000 ? value : null
}

function checkRow(draft: HistoricalDraft, today: string) {
  const { projectId, version, quoteId, stage, createdDate } = draft.item
  const total = quoteId === null ? null : amount(draft.total, 0.01)
  const costTotal = quoteId === null ? null : amount(draft.costTotal, 0)
  const completedDate = stage === closedStage ? draft.completedDate : null
  const invalid = {
    total: quoteId !== null && total === null,
    costTotal: quoteId !== null && costTotal === null,
    completedDate: stage === closedStage && (!completedDate || !validRangeDay(completedDate, today) || completedDate < createdDate),
  }
  return {
    draft, invalid,
    profit: total !== null && costTotal !== null ? computeGrossProfit(total, costTotal) : null,
    value: { projectId, version, quoteId, total, costTotal, completedDate },
  }
}

// A bad selection blocks the whole decision; never silently drop an invalid project or send the page itself.
export function historicalSelection(drafts: HistoricalDraft[], today: string) {
  const rows = drafts.map(draft => checkRow(draft, today))
  const selected = rows.filter(row => row.draft.selected)
  const valid = selected.length > 0 && selected.every(({ invalid }) => !Object.values(invalid).some(Boolean))
  return { rows, selected, items: valid ? selected.map(row => row.value) : null }
}

// A batch conflict does not identify the changed project. At least one selected revision must have
// advanced or left the queue before a fresh read can replace the locked drafts.
export function historicalQueueChanged(previous: HistoricalReviewItem[], latest: HistoricalReviewItem[]) {
  return previous.some(item => {
    const current = latest.find(row => row.projectId === item.projectId)
    return !current || current.version > item.version
  })
}
