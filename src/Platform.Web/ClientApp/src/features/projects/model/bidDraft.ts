import { computeQuoteLineCents } from './quoteMath'
import type { ApprovalStepConfig, PriceSheet, ProjectDetail, ProjectMetadata, ProjectQuote, QuoteLine } from '../api/projectApi'

export const quoteStage = 4

type BidText = (zh: string, en: string) => string

type BidProject = Pick<ProjectDetail, 'stage' | 'result' | 'ownerId'> & {
  content: Pick<ProjectDetail['content'], 'quotes'>
}

// A project has at most one submitted quote that still blocks other submissions.
export function activeBid(quotes: readonly ProjectQuote[]) {
  return quotes.find(({ status }) => status === 'approved' || status === 'pending')
}

export function neighborAfterDelete(quotes: readonly ProjectQuote[], id: string) {
  const index = quotes.findIndex((item) => item.id === id)
  if (index < 0) return null
  return quotes[index + 1]?.id ?? quotes[index - 1]?.id ?? null
}

export function selectBid(
  project: BidProject,
  meta: Pick<ProjectMetadata, 'userId' | 'isAdmin' | 'canApprove'>,
  quoteId: string | null
) {
  const { quotes } = project.content
  const quote = quoteId === null ? quotes.at(-1) : quotes.find((item) => item.id === quoteId)
  const missing = quoteId !== null && !quote
  const open = project.result === 'open' && project.stage !== 6
  const procurement = open && project.stage === quoteStage
  const author = open && (meta.isAdmin || project.ownerId === meta.userId)
  const canEdit = author && quote?.status === 'draft'
  const active = activeBid(quotes)
  const submitter = quote?.submittedBy === meta.userId
  const pending = quote?.steps.findIndex((step) => step.status === 'pending') ?? -1
  const assigned = procurement && quote?.status === 'pending' && meta.canApprove && !submitter &&
    quote.steps[pending]?.userId === meta.userId

  return {
    quote, missing, active,
    canCreate: author && !missing,
    canCopy: author && !!quote,
    canEdit,
    canSubmit: canEdit && procurement && !active,
    canWithdraw: procurement && ((quote?.status === 'pending' && (author || submitter)) ||
      (quote?.status === 'approved' && submitter)),
    decisionStep: assigned ? pending : null,
  }
}

export function submissionIssue(
  steps: readonly ApprovalStepConfig[], meta: Pick<ProjectMetadata, 'users' | 'userId'>, text: BidText
) {
  const people = new Set(steps.map((step) => step.userId))
  if (steps.length < 2 || steps.length > 10 || people.size !== steps.length ||
    steps.some((step) => !step.label?.trim() || step.label.trim().length > 100 || !step.userId)) {
    return text('审批链无效，请联系管理员检查审批设置。', 'Ask an administrator to correct the approval chain.')
  }
  if (people.has(meta.userId)) {
    return text('你在审批链中，不能提交该报价单。', 'You cannot submit a quote you are assigned to review.')
  }
  if (steps.some((step) => !meta.users.some((user) => user.id === step.userId))) {
    return text('审批人不可用，请联系管理员核对账号。', 'Ask an administrator to check unavailable reviewers.')
  }
  return null
}

export function opinionError(opinion: string, approve: boolean, text: BidText) {
  if (opinion.length > 2000) return text('审批意见不能超过 2000 字', 'Use at most 2,000 characters.')
  if (!approve && !opinion.trim()) return text('驳回时请说明修改要求', 'Describe the required changes to reject this quote.')
  return undefined
}

export interface BidLine extends Omit<QuoteLine, 'quantity' | 'unitPrice'> {
  key: number
  quantity: string
  unitPrice: string
}

export interface BidDraft {
  lines: BidLine[]
  note: string
}

export const newBidLine = (key: number): BidLine => ({
  key, name: '', specification: '', quantity: '1', unit: '', unitPrice: '',
})

export function draftFromSheet(sheet: PriceSheet): BidDraft {
  return {
    lines: sheet.lines.length ? sheet.lines.map((line, key) => ({
      ...line, key, quantity: String(line.quantity), unitPrice: String(line.unitPrice),
    })) : [newBidLine(0)],
    note: sheet.note,
  }
}

export function sameDraft(a: BidDraft, b: BidDraft) {
  return a.note === b.note && a.lines.length === b.lines.length && a.lines.every((line, index) => {
    const other = b.lines[index]
    return line.name === other.name && line.specification === other.specification && line.unit === other.unit &&
      line.quantity === other.quantity && line.unitPrice === other.unitPrice
  })
}

// Preserve the original text until validation: neither a blank price nor an extra decimal may be normalized away.
function decimal(raw: string, places: number) {
  const value = raw.trim()
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || (value.split('.')[1]?.length ?? 0) > places) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function validateSheet(draft: BidDraft, text: BidText, kind: 'quote' | 'cost' = 'quote') {
  const cost = kind === 'cost'
  const lines: QuoteLine[] = []
  let totalCents = 0n
  const rows = draft.lines.map(({ name, specification, quantity, unit, unitPrice }, index) => {
    const errors: Partial<Record<keyof QuoteLine, string>> = {}
    if (!name.trim()) errors.name = text('请填写产品名称', 'Enter a product name.')
    else if (name.length > 200) errors.name = text('最多 200 字', 'Up to 200 characters.')
    if (specification.length > 1000) errors.specification = text('最多 1000 字', 'Up to 1,000 characters.')
    if (!unit.trim()) errors.unit = text('请填写单位', 'Enter a unit.')
    else if (unit.length > 20) errors.unit = text('最多 20 字', 'Up to 20 characters.')

    const count = decimal(quantity, 3)
    const price = decimal(unitPrice, 2)
    if (count === null || count <= 0 || count > 1_000_000) {
      errors.quantity = text('大于 0 且不超过 100 万，最多 3 位小数', 'Enter up to 1,000,000, above zero, with at most 3 decimal places.')
    }
    if (!unitPrice.trim()) {
      errors.unitPrice = text(`第 ${index + 1} 行请填写含税单价`, `Line ${index + 1}: enter the tax-inclusive unit price.`)
    } else if (price === null || price < 0 || price > 100_000_000) {
      errors.unitPrice = text('0 至 1 亿，最多 2 位小数', 'Enter 0 to 100,000,000 with at most 2 decimal places.')
    }
    if (count === null || price === null || errors.quantity || errors.unitPrice) return { errors, amount: null }

    const cents = computeQuoteLineCents(count, price)
    totalCents += cents
    lines.push({ name, specification, quantity: count, unit, unitPrice: price })
    return { errors, amount: Number(cents) / 100 }
  })

  const total = (cost || lines.length) && lines.length === draft.lines.length ? Number(totalCents) / 100 : null
  const countError = draft.lines.length > 100 || (!cost && !draft.lines.length)
    ? cost ? text('成本明细不能超过 100 条', 'Enter at most 100 items.') : text('请填写 1 至 100 条报价明细', 'Enter 1 to 100 items.')
    : undefined
  const totalError = total !== null && (totalCents > 100_000_000_000_000n || (!cost && totalCents <= 0n))
    ? cost ? text('成本总额不能超过一万亿元', 'The cost must not exceed CNY 1 trillion.')
      : text('报价总额须大于零且不超过一万亿元', 'The total must be above zero and at most CNY 1 trillion.')
    : undefined
  const noteError = draft.note.length > 4000
    ? text(cost ? '成本说明不能超过 4000 字' : '报价说明不能超过 4000 字', 'Use at most 4,000 characters.') : undefined
  const valid = !countError && !totalError && !noteError && rows.every((row) => !Object.keys(row.errors).length)
  return { rows, total, countError, totalError, noteError, input: valid ? { lines, note: draft.note } : null }
}

export type BidReport = ReturnType<typeof validateSheet>
