import { computeGrossProfit, computeQuoteLineCents, discountedPrice, originalPrice } from './quoteMath'
import type { ApprovalStepConfig, ProjectDetail, ProjectMetadata, ProjectQuote, QuoteLine, QuotePartner } from '../api/projectApi'

export const quoteStage = 4

type BidText = (zh: string, en: string) => string

type BidProject = Pick<ProjectDetail, 'stage' | 'result' | 'ownerId'> & {
  content: Pick<ProjectDetail['content'], 'quotes'>
}

// A project has at most one submitted quote that still blocks other submissions.
export function activeBid(quotes: readonly ProjectQuote[]) {
  return quotes.find(({ status }) => status === 'approved' || status === 'pending')
}

export function selectBid(
  project: BidProject,
  meta: Pick<ProjectMetadata, 'userId' | 'isAdmin' | 'canApprove'>,
  quoteId: string | null
) {
  const { quotes } = project.content
  // No id means the list, never an implicit selection of the last quote.
  const quote = quoteId === null ? undefined : quotes.find((item) => item.id === quoteId)
  const missing = quoteId !== null && !quote
  const open = project.result === 'open'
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

export interface BidLine extends Omit<QuoteLine, 'quantity' | 'unitPrice' | 'costPrice' | 'listPrice'> {
  key: number
  quantity: string
  costPrice: string
  listPrice: string
}

export interface BidDraft {
  lines: BidLine[]
  note: string
  discountRate: string
  partners: (Omit<QuotePartner, 'amount'> & { amount: string })[]
}

export function draftFromSheet(sheet: ProjectQuote): BidDraft {
  return {
    lines: sheet.lines.map(({ groupKey, product, name, specification, quantity, unit, costPrice, listPrice, taxRate, remark }, key) => ({
      key, groupKey, product, name, specification, unit, taxRate, remark,
      quantity: String(quantity), costPrice: String(costPrice), listPrice: String(listPrice),
    })),
    note: sheet.note,
    discountRate: String(sheet.discountRate),
    partners: sheet.partners.map(({ amount, ...partner }) => ({ ...partner, amount: String(amount) })),
  }
}

export function sameDraft(a: BidDraft, b: BidDraft) {
  return a.note === b.note && a.discountRate === b.discountRate && a.partners.length === b.partners.length &&
    a.partners.every(({ name, amount, contribution }, i) => name === b.partners[i].name && amount === b.partners[i].amount &&
      contribution === b.partners[i].contribution) && a.lines.length === b.lines.length && a.lines.every((line, i) =>
      (Object.keys(line) as (keyof BidLine)[]).every(key => key === 'key' || line[key] === b.lines[i][key]))
}

// Preserve the original text until validation: neither a blank price nor an extra decimal may be normalized away.
function decimal(raw: string, places: number) {
  const value = raw.trim()
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || (value.split('.')[1]?.length ?? 0) > places) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function price(raw: string) {
  const value = decimal(raw, 2)
  return value !== null && value <= 100_000_000 ? value : null
}

function discount(raw: string) {
  const rate = decimal(raw, 2)
  return rate !== null && rate > 0 && rate <= 100 ? rate : null
}

export function priceByMargin(draft: BidDraft, target: string, text: BidText) {
  const margin = decimal(target, 2)
  const rate = discount(draft.discountRate)
  if (margin === null || margin >= 100) throw Error(text('毛利率须为 0 至 99.99%，最多两位小数', 'Use 0–99.99%, up to two decimals.'))
  if (rate === null) throw Error(text('请先检查整单折扣率', 'Check the discount first.'))
  if (!draft.lines.length) throw Error(text('请先配置产品', 'Add products first.'))
  const lines = draft.lines.map((line, i) => {
    const cost = price(line.costPrice)
    if (cost === null) throw Error(text(`请检查第 ${i + 1} 行采购单价`, `Check purchase price on line ${i + 1}.`))
    const result = originalPrice(cost, margin, rate)
    if (result === null) throw Error(text(`第 ${i + 1} 行原价超过 1 亿元，请调整毛利率或折扣率`,
      `List price exceeds 100 million on line ${i + 1}. Adjust margin or discount.`))
    return { ...line, listPrice: String(result) }
  })
  return { ...draft, lines }
}

function contractChain(draft: BidDraft, total: number | null, text: BidText) {
  const names = new Set<string>()
  const partners: QuotePartner[] = []
  let purchase = total
  const chain = draft.partners.map(({ name, amount, contribution }) => {
    const errors: Partial<Record<keyof QuotePartner, string>> = {}
    const normalized = name.trim().toLowerCase()
    if (!normalized || name.length > 200) errors.name = text('请填写渠道名称，最多 200 字', 'Enter a name, up to 200 characters.')
    else if (names.has(normalized)) errors.name = text('渠道名称重复', 'Duplicate channel.')
    names.add(normalized)
    if (!contribution.trim() || contribution.length > 200) errors.contribution = text('请填写渠道贡献，最多 200 字', 'Enter contribution, up to 200 characters.')
    const value = decimal(amount, 2)
    const sale = value !== null && value > 0 && value <= 1_000_000_000_000 ? value : null
    if (sale === null) errors.amount = text('须大于零，最多两位小数，不超过一万亿元', 'Use 0.01–1 trillion, up to two decimals.')
    else partners.push({ name: name.trim(), amount: sale, contribution: contribution.trim() })
    const row = { errors, purchase, sale, profit: sale !== null && purchase !== null ? computeGrossProfit(sale, purchase) : null }
    purchase = sale
    return row
  })
  return { chain, partners }
}

export function validateSheet(draft: BidDraft, text: BidText) {
  const discountRate = discount(draft.discountRate)
  const discountError = discountRate === null ? text('折扣率须为 0.01% 至 100%，最多两位小数', 'Use 0.01–100%, up to two decimals.') : undefined
  const lines: QuoteLine[] = []
  const groups = new Map<number, string>()
  let totalCents = 0n, costCents = 0n, listCents = 0n
  const rows = draft.lines.map((line, index) => {
    const errors: Partial<Record<keyof BidLine, string>> = {}
    const { groupKey, product, name, unit, taxRate, specification, remark, quantity, costPrice, listPrice } = line
    if (!product.trim() || product.length > 200) errors.product = text('请填写产品名称，最多 200 字', 'Enter a product, up to 200 characters.')
    if (!Number.isInteger(groupKey) || groupKey < 1 || groupKey > 1_000_000 || (groups.has(groupKey) &&
      (groups.get(groupKey) !== product || draft.lines[index - 1]?.groupKey !== groupKey))) {
      errors.product = text('同一产品组必须连续且名称一致', 'Keep product groups together with a consistent name.')
    }
    groups.set(groupKey, product)
    if (!name.trim() || name.length > 200) errors.name = text('请填写物料名称，最多 200 字', 'Enter an item, up to 200 characters.')
    if (specification.length > 1000) errors.specification = text('最多 1000 字', 'Up to 1,000 characters.')
    if (remark.length > 1000) errors.remark = text('最多 1000 字', 'Up to 1,000 characters.')
    if (!unit.trim() || unit.length > 20) errors.unit = text('请填写单位，最多 20 字', 'Enter a unit, up to 20 characters.')
    if (taxRate.length > 20) errors.taxRate = text('最多 20 字', 'Up to 20 characters.')
    const count = decimal(quantity, 3)
    const buy = price(costPrice), list = price(listPrice)
    if (count === null || count <= 0 || count > 1_000_000) errors.quantity = text('大于 0 且不超过 100 万，最多 3 位小数', 'Use 0.001–1,000,000, up to three decimals.')
    const priceError = text('0 至 1 亿，最多 2 位小数', 'Use 0–100 million, up to two decimals.')
    if (buy === null) errors.costPrice = costPrice.trim() ? priceError : text('请填写采购单价', 'Enter purchase price.')
    if (list === null) errors.listPrice = listPrice.trim() ? priceError : text('请填写原价', 'Enter list price.')
    const unitPrice = list !== null && discountRate !== null ? discountedPrice(list, discountRate) : null
    const subtotal = (value: number | null) => count !== null && !errors.quantity && value !== null ? computeQuoteLineCents(count, value) : null
    const cost = subtotal(buy), amount = subtotal(unitPrice), original = subtotal(list)
    costCents += cost ?? 0n
    totalCents += amount ?? 0n
    listCents += original ?? 0n
    if (count !== null && buy !== null && list !== null && unitPrice !== null) {
      lines.push({ groupKey, product, name, unit, taxRate, specification, remark, quantity: count, costPrice: buy, listPrice: list, unitPrice })
    }
    return { errors, unitPrice, cost: cost === null ? null : Number(cost) / 100, amount: amount === null ? null : Number(amount) / 100 }
  })
  const total = rows.length && rows.every(row => row.amount !== null) ? Number(totalCents) / 100 : null
  const costTotal = rows.length && rows.every(row => row.cost !== null) ? Number(costCents) / 100 : null
  const listTotal = rows.length && rows.every(row => !row.errors.listPrice && !row.errors.quantity) ? Number(listCents) / 100 : null
  const { chain, partners } = contractChain(draft, total, text)
  const countError = !rows.length || rows.length > 100 ? text('请配置 1 至 100 条物料', 'Configure 1 to 100 items.') : undefined
  const totalError = total !== null && (total <= 0 || total > 1_000_000_000_000)
    ? text('报价总额须大于零且不超过一万亿元', 'The total must be above zero and at most CNY 1 trillion.')
    : costTotal !== null && costTotal > 1_000_000_000_000 ? text('采购成本不能超过一万亿元', 'Cost cannot exceed CNY 1 trillion.') : undefined
  const noteError = draft.note.length > 4000 ? text('产品配置说明不能超过 4000 字', 'Use at most 4,000 characters.') : undefined
  const valid = !countError && !totalError && !noteError && chain.length <= 4 &&
    [...rows, ...chain].every(row => !Object.keys(row.errors).length)
  return { rows, total, costTotal, listTotal, chain, countError, totalError, noteError, discountError,
    profit: total !== null && costTotal !== null ? computeGrossProfit(total, costTotal) : null,
    input: valid && discountRate !== null ? { lines, note: draft.note, partners, discountRate } : null }
}

export type BidReport = ReturnType<typeof validateSheet>
