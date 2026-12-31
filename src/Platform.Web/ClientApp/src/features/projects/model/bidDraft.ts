import { maxLevels, minLevels } from './approvalRoutes'
import { contractChain, dealError, type ChainDraft } from './contractChain'
import { computeGrossProfit, estimatedProfitAtMargin, saleByProfit } from './quoteMath'
import { calculatePricing, categories, categoryLabel, decimal, price, type PricingDraft } from './quotePricing'
import type { ApprovalStepConfig, ContractRow, ProjectDetail, ProjectMetadata, ProjectQuote, QuoteCategory, QuoteLine } from '../api/projectApi'
export { categories, categoryLabel } from './quotePricing'

export const quoteStage = 4

type BidText = (zh: string, en: string) => string

export function bidKindLabel(kind: ProjectQuote['kind'], text: BidText) {
  return kind === 'simple' ? text('简易报价单', 'Simple quote') : text('标准报价单', 'Standard quote')
}

type BidProject = Pick<ProjectDetail, 'stage' | 'result' | 'ownerId'> & {
  content: Pick<ProjectDetail['content'], 'quotes'>
}

// A project has at most one submitted quote that still blocks other submissions.
export function activeBid(quotes: readonly ProjectQuote[]) {
  return quotes.find(({ status }) => status === 'approved' || status === 'pending')
}

function soleApproverId({ steps }: ProjectQuote) {
  const [step] = steps
  return steps.length === 1 && step.status === 'approved' && step.decidedAt != null ? step.userId : null
}

export function approvedWithdrawalHint(quote: ProjectQuote, text: BidText, stage = quoteStage) {
  if (quote.submittedBy === null && !soleApproverId(quote)) return text(
    '该单未记录提交人，也无法确认唯一批准人，不能撤回。', 'This quote cannot be withdrawn because neither a submitter nor a sole approver is recorded.')
  const hint = quote.submittedBy === null
    ? text('仅实际批准人可在引导采购阶段撤回该单，且须为项目负责人或管理员。',
      'Only the person who approved this quote can withdraw it at procurement guidance, and only as the project owner or an administrator.')
    : text('仅原提交人可在引导采购阶段撤回该单。', 'Only the original submitter can withdraw this quote at procurement guidance.')
  return stage > quoteStage ? text('如需更换报价单，请先回退项目阶段。', 'To replace this quote, move the project back first. ') + hint : hint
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
  const canWithdraw = procurement && (
    (quote?.status === 'pending' && (author || submitter)) ||
    (quote?.status === 'approved' && (quote.submittedBy === null ? author && soleApproverId(quote) === meta.userId : submitter))
  )
  const pending = quote?.steps.findIndex((step) => step.status === 'pending') ?? -1
  const assigned = procurement && quote?.status === 'pending' && meta.canApprove &&
    (!submitter || quote.allowSelfApproval === true) && quote.steps.length <= maxLevels &&
    quote.steps[pending]?.userId === meta.userId && quote.steps.slice(0, pending).every(step => step.status === 'approved')

  return {
    quote, missing, active,
    canCreate: author && !missing,
    canCopy: author && !!quote,
    canEdit,
    canSubmit: canEdit && procurement && !active,
    canWithdraw,
    decisionStep: assigned ? pending : null,
  }
}

export function submissionIssue(
  { steps, allowSelfApproval }: { steps: readonly ApprovalStepConfig[]; allowSelfApproval?: boolean },
  meta: Pick<ProjectMetadata, 'users' | 'userId' | 'canApprove'>, text: BidText
) {
  if (steps.length < minLevels || steps.length > maxLevels) return text(
    `请联系管理员将审批路线设为 ${minLevels} 至 ${maxLevels} 级。`, `Ask an administrator to configure ${minLevels}–${maxLevels} approval levels.`)
  const invalid = steps.findIndex(step => !step.label?.trim() || step.label.trim().length > 100 || !step.userId)
  if (invalid >= 0) return text(`请联系管理员核对第 ${invalid + 1} 级审批名称和审批人。`,
    `Ask an administrator to check the name and reviewer at level ${invalid + 1}.`)
  const duplicate = steps.findIndex((step, i) => steps.findIndex(other => other.userId === step.userId) !== i)
  if (duplicate >= 0) return text(`第 ${duplicate + 1} 级审批人重复，请联系管理员更换。`,
    `Ask an administrator to replace the duplicate reviewer at level ${duplicate + 1}.`)
  const ownStep = steps.findIndex(step => step.userId === meta.userId)
  if (ownStep >= 0 && (allowSelfApproval !== true || !meta.canApprove)) {
    return text(`你是第 ${ownStep + 1} 级审批人，不能提交自己的报价。请联系管理员调整审批路线。`,
      `You are the level ${ownStep + 1} reviewer. Ask an administrator to change the route before submitting your quote.`)
  }
  const unavailable = steps.findIndex(step => !meta.users.some(user => user.id === step.userId))
  if (unavailable >= 0) {
    return text(`第 ${unavailable + 1} 级审批人不可用，请联系管理员核对账号。`,
      `Ask an administrator to check the unavailable reviewer at level ${unavailable + 1}.`)
  }
  return null
}

export function opinionError(opinion: string, approve: boolean, text: BidText) {
  if (opinion.length > 2000) return text('审批意见不能超过 2000 字', 'Use at most 2,000 characters.')
  if (!approve && !opinion.trim()) return text('驳回时请说明修改要求', 'Describe the required changes to reject this quote.')
  return undefined
}

export interface SimpleBidDraft {
  total: string
  costTotal: string
  // Only while typing or invalid. Once committed, the cost in cents replaces this input.
  adjustment?: { field: 'profit' | 'margin'; value: string }
}

export function simpleDraftFromSheet({ total, costTotal }: ProjectQuote): SimpleBidDraft {
  return { total: String(total), costTotal: String(costTotal) }
}

const maxTotal = 1_000_000_000_000

// Changing profit or margin keeps the sale fixed. Round the signed profit once, then subtract in cents.
function costFromAdjustment(total: number, { field, value }: NonNullable<SimpleBidDraft['adjustment']>) {
  const raw = value.trim()
  const negative = raw.startsWith('-')
  const magnitude = decimal(negative ? raw.slice(1) : raw, 2)
  if (magnitude === null || /\s/.test(raw)) return null
  if (field === 'margin' && !negative && magnitude > 100) return null
  if (magnitude > maxTotal * 10_000) return null // even a one-fen sale would exceed the cost limit
  const profit = field === 'profit' ? magnitude : estimatedProfitAtMargin(total, magnitude)
  if (profit > maxTotal) return null
  return saleByProfit(total, negative ? profit : -profit)
}

export function validateSimpleBid(draft: SimpleBidDraft, text: BidText) {
  const errors: Partial<Record<'total' | 'costTotal' | 'profit' | 'margin', string>> = {}
  const total = decimal(draft.total, 2)
  if (total === null || total <= 0 || total > maxTotal) {
    errors.total = text('出货价格须大于零且不超过一万亿元，最多两位小数', 'Enter a sale of 0.01–1 trillion, up to two decimals.')
  }
  const { adjustment } = draft
  const costTotal = !adjustment ? decimal(draft.costTotal, 2)
    : total !== null && !errors.total ? costFromAdjustment(total, adjustment) : null
  if (costTotal === null || costTotal < 0 || costTotal > maxTotal) {
    if (!adjustment) errors.costTotal = text('拿货成本须为零至一万亿元，最多两位小数', 'Enter a cost of 0–1 trillion, up to two decimals.')
    else if (!errors.total) errors[adjustment.field] = adjustment.field === 'margin'
      ? text('毛利率不能超过 100%，最多两位小数，折算成本不能超过一万亿元', 'Use up to 100% and two decimals, with cost at most 1 trillion.')
      : text('毛利金额不能超过出货价格，最多两位小数，折算成本不能超过一万亿元', 'Profit cannot exceed the sale. Use up to two decimals, with cost at most 1 trillion.')
  }
  const input = total !== null && costTotal !== null && !Object.keys(errors).length ? { total, costTotal } : null
  return { total, costTotal, errors, input, profit: input && computeGrossProfit(input.total, input.costTotal) }
}

export type SimpleBidReport = ReturnType<typeof validateSimpleBid>

export interface BidLine extends Omit<QuoteLine, 'quantity' | 'unitPrice' | 'costPrice' | 'category' | 'amount'> {
  key: number
  category: QuoteCategory | ''
  quantity: string
  costPrice: string
  unitPrice: string
}

export interface BidDraft extends ChainDraft {
  lines: BidLine[]
  contractRows?: ContractRow[]
  note: string
  pricing: PricingDraft
}

export function draftFromSheet(sheet: ProjectQuote): BidDraft {
  const { mode, rates, gateway, cloud, service, total } = sheet.pricing
  return {
    lines: sheet.lines.map(({ groupKey, category, product, name, specification, quantity, unit, costPrice, unitPrice, taxRate, remark }, key) => ({
      key, groupKey, category, product, name, specification, unit, taxRate, remark,
      quantity: String(quantity), costPrice: String(costPrice), unitPrice: String(unitPrice),
    })),
    note: sheet.note, contractRows: sheet.contractRows ?? undefined,
    pricing: { mode, gateway: String(gateway), cloud: String(cloud), service: String(service), total: String(total),
      rates: { gateway: String(rates.gateway), cloud: String(rates.cloud), service: String(rates.service) } },
    companyRoles: sheet.companyRoles, winningTier: sheet.winningTier,
    partners: sheet.partners.map(({ amount, ...partner }) => ({ ...partner, amount: String(amount) })),
  }
}

export function sameDraft(a: BidDraft | SimpleBidDraft, b: BidDraft | SimpleBidDraft) {
  if ('total' in a || 'total' in b) {
    return 'total' in a && 'total' in b && a.total === b.total && a.costTotal === b.costTotal &&
      a.adjustment?.field === b.adjustment?.field && a.adjustment?.value === b.adjustment?.value
  }
  const sameRoles = (left: string[], right: string[]) => left.length === right.length && left.every((role, i) => role === right[i])
  return a.note === b.note && a.pricing.mode === b.pricing.mode && a.pricing.total === b.pricing.total &&
    categories.every(key => a.pricing[key] === b.pricing[key] && a.pricing.rates[key] === b.pricing.rates[key]) &&
    a.companyIssue === b.companyIssue && a.winningTier === b.winningTier && sameRoles(a.companyRoles, b.companyRoles) &&
    a.partners.length === b.partners.length && a.partners.every(({ channelId, amount, roles, issue }, i) =>
      channelId === b.partners[i].channelId && amount === b.partners[i].amount && issue === b.partners[i].issue && sameRoles(roles, b.partners[i].roles)) &&
    a.lines.length === b.lines.length && a.lines.every((line, i) =>
      (Object.keys(line) as (keyof BidLine)[]).every(key => key === 'key' || line[key] === b.lines[i][key])) &&
    (a.contractRows === b.contractRows || JSON.stringify(a.contractRows) === JSON.stringify(b.contractRows))
}

export function validateSheet(draft: BidDraft, text: BidText, availableChannels?: ReadonlySet<string>) {
  const { rows: calculated, pricing, errors: pricingErrors, rateErrors, ...summary } = calculatePricing(draft, text)
  if (draft.companyIssue) {
    summary.total = null
    summary.profit = null
  }
  const { total, costTotal } = summary
  const lines: QuoteLine[] = []
  const groups = new Map<number, BidLine>()
  const rows = draft.lines.map((line, index) => {
    const errors: Partial<Record<keyof BidLine, string>> = {}
    const { groupKey, category, product, name, unit, taxRate, specification, remark, costPrice } = line
    if (!category || !categories.includes(category)) errors.category = text('请选择产品分类', 'Choose a category.')
    else if (groups.has(groupKey) && groups.get(groupKey)?.category !== category) errors.category = text('同组物料须属于同一类', 'Use one category per group.')
    if (!product.trim() || product.length > 200) errors.product = text('请填写产品名称，最多 200 字', 'Enter a product, up to 200 characters.')
    if (!Number.isInteger(groupKey) || groupKey < 1 || groupKey > 1_000_000 || (groups.has(groupKey) &&
      (groups.get(groupKey)?.product !== product || draft.lines[index - 1]?.groupKey !== groupKey))) {
      errors.product = text('同一产品组必须连续且名称一致', 'Keep product groups together with a consistent name.')
    }
    groups.set(groupKey, line)
    if (!name.trim() || name.length > 200) errors.name = text('请填写物料名称，最多 200 字', 'Enter an item, up to 200 characters.')
    if (specification.length > 1000) errors.specification = text('最多 1000 字', 'Up to 1,000 characters.')
    if (remark.length > 1000) errors.remark = text('最多 1000 字', 'Up to 1,000 characters.')
    if (!unit.trim() || unit.length > 20) errors.unit = text('请填写单位，最多 20 字', 'Enter a unit, up to 20 characters.')
    if (taxRate.length > 20) errors.taxRate = text('最多 20 字', 'Up to 20 characters.')
    const { quantity: count, unitPrice, cost, sale } = calculated[index]
    const buy = price(costPrice)
    if (count === null) errors.quantity = text('大于 0 且不超过 100 万，最多 3 位小数', 'Use 0.001–1,000,000, up to three decimals.')
    const priceError = text('0 至 1 亿，最多 2 位小数', 'Use 0–100 million, up to two decimals.')
    if (buy === null) errors.costPrice = costPrice.trim() ? priceError : text('请填写采购单价', 'Enter the purchase price.')
    if (draft.pricing.mode === 'discount' && unitPrice === null) {
      errors.unitPrice = line.unitPrice.trim() ? priceError : text('请填写销售单价或按毛利率计算', 'Enter a sale price or calculate from margin.')
    }
    const amount = sale === null ? null : Number(sale) / 100
    if (category && count !== null && buy !== null && unitPrice !== null && amount !== null) {
      lines.push({ groupKey, category, product, name, unit, taxRate, specification, remark, quantity: count,
        costPrice: buy, unitPrice, amount })
    }
    return { errors, unitPrice, cost: cost === null ? null : Number(cost) / 100, amount }
  })
  const { chain, partners, valid: chainValid } = contractChain(draft, total, text, availableChannels)
  const countError = !rows.length || rows.length > 100 ? text('请配置 1 至 100 条物料', 'Configure 1 to 100 items.') : undefined
  const totalError = total !== null && (total <= 0 || total > 1_000_000_000_000)
    ? text('报价总额须大于零且不超过一万亿元', 'The total must be above zero and at most CNY 1 trillion.')
    : costTotal !== null && costTotal > 1_000_000_000_000 ? text('采购成本不能超过一万亿元', 'Cost cannot exceed CNY 1 trillion.') : undefined
  const noteError = draft.note.length > 4000 ? text('产品配置说明不能超过 4000 字', 'Use at most 4,000 characters for configuration notes.') : undefined
  const valid = !countError && !totalError && !noteError && chainValid && lines.length === rows.length &&
    !Object.keys(pricingErrors).length && !Object.keys(rateErrors).length && rows.every(row => !Object.keys(row.errors).length)
  return { rows, ...summary, chain, countError, totalError, noteError, pricingErrors, rateErrors,
    input: valid ? { lines, contractRows: draft.contractRows, note: draft.note, partners, pricing, companyRoles: draft.companyRoles, winningTier: draft.winningTier } : null }
}

export type BidReport = ReturnType<typeof validateSheet>

/** Keep the action bar short. Saving or submitting still reveals all errors and focuses the first field. */
export function firstBidIssue(draft: BidDraft, report: BidReport, text: BidText) {
  if (report.input) return null
  if (report.countError) return text('产品明细：', 'Product items: ') + report.countError
  for (const [index, row] of report.rows.entries()) {
    const issue = Object.entries(row.errors)[0]
    if (!issue) continue
    const [key, message] = issue
    const labels: Record<string, string> = {
      quantity: text('数量', ' quantity'), costPrice: text('采购单价', ' purchase price'), unitPrice: text('销售单价', ' sale price'),
      specification: text('规格说明', ' specification'), taxRate: text('税率', ' tax rate'), remark: text('备注', ' notes'),
    }
    const field = labels[key] ?? ''
    return text(`产品明细第 ${index + 1} 行${field}：${message}`, `Item ${index + 1}${field}: ${message}`)
  }
  if (report.totalError) return report.totalError
  if (report.pricingErrors.total) return text('整单含税总价：', 'Quote total incl. tax: ') + report.pricingErrors.total
  for (const category of categories) {
    const label = categoryLabel(category, text)
    if (report.pricingErrors[category]) return label + text('分类报价：', ' subtotal: ') + report.pricingErrors[category]
    if (report.rateErrors[category]) return label + text('原厂折扣率：', ' vendor discount: ') + report.rateErrors[category]
  }
  if (report.noteError) return report.noteError
  const dealFields = { amount: text('成交金额', 'Sale'), profit: text('毛利金额', 'Gross profit'), margin: text('毛利率', 'Gross margin') }
  const dealIssue = (issue: NonNullable<ChainDraft['companyIssue']>) => dealFields[issue.field] + text('：', ': ') + dealError(issue, text)
  if (draft.companyIssue) return text('合同链「我司出货」', 'Contract chain, our company: ') + dealIssue(draft.companyIssue)
  for (const [index, row] of report.chain.entries()) {
    const issue = draft.partners[index].issue
    const error = row.errors.channelId ?? row.errors.roles ?? (issue ? dealIssue(issue) : row.errors.amount)
    if (error) return text(`合同链第 ${index + 1} 家渠道：${error}`, `Reseller ${index + 1} in the contract chain: ${error}`)
  }
  return text('请核对合同链的渠道数量、角色分工和中标方。', 'Check the number of resellers, roles and winning tier in the contract chain.')
}
