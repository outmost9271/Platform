import type { QuotePartner, QuotePartnerInput } from '../api/projectApi'
import type { BidDraft } from './bidDraft'
import { computeGrossProfit, saleByMargin, saleByProfit } from './quoteMath'
import { decimal, defaultPricing } from './quotePricing'

type Text = (zh: string, en: string) => string
export const channelLimit = 4
export const chainRoles: Record<string, string> = {
  实施交付: 'Implementation', 过单垫资: 'Order financing', 中标投标: 'Bidding', 商务推进: 'Business development',
  集成总包: 'Systems integration', 售前支持: 'Pre-sales support', 售后维保: 'After-sales service',
}
export type DealField = 'amount' | 'profit' | 'margin'
type Issue = { field: DealField; raw: string; reason: 'precision' | 'base' | 'margin' | 'amount' | 'zeroCost' }
export interface ChainDraft {
  companyRoles: string[]
  winningTier: number
  companyIssue?: Issue
  partners: (Omit<QuotePartner, 'amount'> & { amount: string; issue?: Issue })[]
}

export function dealError(issue: Issue, text: Text) {
  switch (issue.reason) {
    case 'precision': return text('请填写数字，最多两位小数', 'Use a number with up to two decimals.')
    case 'base': return text('请先补齐采购成本或上一层成交金额', 'Enter the cost or previous sale first.')
    case 'margin': return text('毛利率须小于 100%', 'Margin must be below 100%.')
    case 'amount': return text('成交金额须大于零且不超过一万亿元', 'Sale must be between 0.01 and 1 trillion.')
    case 'zeroCost': return text('采购成本为零，请在产品明细中填写销售单价', 'For zero cost, enter sales prices in the item list.')
  }
}

export function removeChannel(draft: BidDraft, tier: number): BidDraft {
  if (tier < 1 || tier > draft.partners.length) return draft
  const { winningTier } = draft
  return { ...draft, partners: draft.partners.toSpliced(tier - 1, 1),
    winningTier: winningTier === tier ? 0 : winningTier > tier ? winningTier - 1 : winningTier }
}

const maxAmount = 1_000_000_000_000
const validAmount = (value: number | null): value is number => value !== null && value > 0 && value <= maxAmount

// Only the sale is authoritative. A new cost changes downstream profit, not the downstream sale.
function resolveDeal(base: number | null, field: DealField, raw: string): number | Issue['reason'] {
  const trimmed = raw.trim()
  const negative = trimmed.startsWith('-')
  const magnitude = decimal(negative ? trimmed.slice(1) : trimmed, 2)
  if (magnitude === null || /\s/.test(trimmed) || magnitude > maxAmount) return 'precision'
  const value = negative ? -magnitude : magnitude
  if (field === 'amount') return validAmount(value) ? value : 'amount'
  if (base === null) return 'base'
  if (field === 'margin' && value >= 100) return 'margin'
  const amount = field === 'profit' ? saleByProfit(base, value) : saleByMargin(base, value)
  return validAmount(amount) ? amount : 'amount'
}

// Preserve incomplete input (e.g. a minus sign) without replacing a previously valid pricing scheme.
export function editDeal(draft: BidDraft, tier: number, field: DealField, raw: string,
  level: { purchase: number | null; sale: number | null }): BidDraft {
  const amount = tier === 0 && level.purchase === 0 ? 'zeroCost' : resolveDeal(level.purchase, field, raw)
  const issue = typeof amount === 'string' ? { field, raw, reason: amount } : undefined
  if (tier === 0) {
    if (typeof amount !== 'number' || amount === level.sale) return { ...draft, companyIssue: issue }
    return { ...draft, companyIssue: undefined,
      pricing: { ...defaultPricing(), mode: 'total', rates: draft.pricing.rates, total: String(amount) } }
  }
  const partner = draft.partners[tier - 1]
  return { ...draft, partners: draft.partners.with(tier - 1, { ...partner, issue,
    amount: typeof amount === 'number' ? String(amount) : partner.amount }) }
}

function validRoles(roles: string[]) {
  return roles.every(role => Object.hasOwn(chainRoles, role)) && new Set(roles).size === roles.length
}

export function contractChain(draft: ChainDraft, total: number | null, text: Text, available?: ReadonlySet<string>) {
  const { companyRoles, winningTier } = draft
  const selected = new Set<string>()
  const partners: QuotePartnerInput[] = []
  let purchase = total
  const chain = draft.partners.map(({ channelId, name, amount, roles, issue }) => {
    const errors: Partial<Record<keyof QuotePartnerInput, string>> = {}
    // Masked references remain in their original slots. A newly added, unselected row has an empty ID.
    if (available || channelId !== null || name !== null) {
      if (!channelId) errors.channelId = text('请选择渠道', 'Select a reseller.')
      else if (selected.has(channelId)) errors.channelId = text('渠道不能重复', 'Reseller already selected.')
      else if (available && !available.has(channelId)) errors.channelId = text('渠道已失效，请重新选择或移除此行', 'Reselect the reseller or remove this row.')
      if (channelId) selected.add(channelId)
    }
    if (!roles.length || !validRoles(roles)) errors.roles = text('请选择角色分工', 'Select at least one role.')
    const value = decimal(amount, 2)
    const sale = !issue && validAmount(value) ? value : null
    if (sale === null) errors.amount = issue ? dealError(issue, text) : text('请填写有效的成交金额', 'Enter a valid sale amount.')
    else partners.push({ channelId, amount: sale, roles })
    const row = { errors, purchase, sale, profit: sale !== null && purchase !== null ? computeGrossProfit(sale, purchase) : null }
    purchase = sale
    return row
  })
  const valid = !draft.companyIssue && validRoles(companyRoles) && chain.length <= channelLimit &&
    Number.isInteger(winningTier) && winningTier >= 0 && winningTier <= chain.length && chain.every(row => !Object.keys(row.errors).length)
  return { chain, partners, valid }
}
