import type { PricingMode, QuoteCategory, QuotePricing } from '../api/projectApi'
import type { BidDraft, BidLine } from './bidDraft'
import { allocatedUnitPrice, allocateTotal, computeGrossProfit, computeQuoteLineCents, discountedPrice, originalPrice, saleByMargin } from './quoteMath'

type Text = (zh: string, en: string) => string
export const categories: readonly QuoteCategory[] = ['gateway', 'cloud', 'service']
export function categoryLabel(category: QuoteCategory, text: Text) {
  return { gateway: text('网关产品', 'Gateway'), cloud: text('大云产品', 'Cloud'), service: text('服务', 'Services') }[category]
}

export type PricingDraft = { mode: PricingMode } & Record<QuoteCategory | 'total', string>
export const defaultPricing = (): PricingDraft => ({ mode: 'discount', gateway: '100', cloud: '100', service: '100', total: '0' })
const maxTotal = 1_000_000_000_000

// Never normalize blank amounts to zero or silently round an over-precise input.
export function decimal(raw: string, places: number) {
  const value = raw.trim()
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || (value.split('.')[1]?.length ?? 0) > places) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function discount(value: string) {
  const rate = decimal(value, 2)
  return rate !== null && rate > 0 && rate <= 100 ? rate : null
}

export function price(value: string) {
  const amount = decimal(value, 2)
  return amount !== null && amount <= 100_000_000 ? amount : null
}

interface Material {
  quantity: number | null
  list: number | null
  cost: bigint | null
  original: bigint | null
  sale: bigint | null
  unitPrice: number | null
  category: BidLine['category']
}

function sum(rows: Material[], field: 'sale' | 'cost' | 'original') {
  if (!rows.length) return null
  let cents = 0n
  for (const row of rows) {
    const value = row[field]
    if (value === null) return null
    cents += value
  }
  return Number(cents) / 100
}

function summary(rows: Material[]) {
  const costTotal = sum(rows, 'cost'), listTotal = sum(rows, 'original'), total = sum(rows, 'sale')
  const profit = total !== null && costTotal !== null ? computeGrossProfit(total, costTotal) : null
  return { costTotal, listTotal, total, profit, count: rows.length }
}

export function calculatePricing(draft: BidDraft, text: Text) {
  const { mode } = draft.pricing
  const pricing: QuotePricing = { mode, gateway: 0, cloud: 0, service: 0, total: 0 }
  const errors: Partial<Record<QuoteCategory | 'total', string>> = {}
  const rows: Material[] = draft.lines.map(line => {
    const count = decimal(line.quantity, 3)
    const quantity = count !== null && count > 0 && count <= 1_000_000 ? count : null
    const buy = price(line.costPrice), list = price(line.listPrice)
    const subtotal = (value: number | null) => quantity !== null && value !== null ? computeQuoteLineCents(quantity, value) : null
    return { category: line.category, quantity, list, original: subtotal(list), cost: subtotal(buy), sale: null, unitPrice: null }
  })
  const byCategory = (category: QuoteCategory) => rows.filter(row => row.category === category)
  function distribute(scope: Material[], key: QuoteCategory | 'total') {
    const target = decimal(draft.pricing[key], 2)
    if (target === null || target > maxTotal || (key === 'total' && !target)) {
      errors[key] = key === 'total' ? text('请填写正金额，最多两位小数，上限一万亿元', 'Use 0.01–1 trillion, up to two decimals.')
        : text('请填写非负金额，最多两位小数，上限一万亿元', 'Use 0–1 trillion, up to two decimals.')
      return
    }
    pricing[key] = target
    if (scope.some(row => row.original === null || !row.category)) return
    const allocation = allocateTotal(target, scope.map(row => row.original!))
    if (!allocation) {
      errors[key] = text('原价合计为零，无法分摊正金额', 'Positive totals require a positive list value.')
      return
    }
    const prices = scope.map((row, i) => allocatedUnitPrice(allocation[i], row.quantity!))
    if (prices.includes(null)) {
      errors[key] = text('分摊后单价超过 1 亿元，请调整金额', 'Allocated unit price exceeds 100 million.')
      return
    }
    scope.forEach((row, i) => { row.sale = allocation[i]; row.unitPrice = prices[i] })
  }
  if (mode === 'total') {
    distribute(rows, 'total')
  } else {
    for (const category of categories) {
      const scope = byCategory(category)
      if (mode === 'categoryTotal') {
        if (scope.length) distribute(scope, category)
        continue
      }
      const rate = discount(draft.pricing[category])
      if (rate === null) {
        errors[category] = text('请填 0.01% 至 100%，最多两位小数', 'Use 0.01–100%, up to two decimals.')
        continue
      }
      pricing[category] = rate
      for (const row of scope) {
        if (row.list === null) continue
        row.unitPrice = discountedPrice(row.list, rate)
        if (row.quantity !== null) row.sale = computeQuoteLineCents(row.quantity, row.unitPrice)
      }
    }
  }
  const breakdown = categories.map(category => ({ category, ...summary(byCategory(category)) }))
  const unclassified = new Set(draft.lines.filter(line => !line.category).map(line => line.groupKey)).size
  return { rows, pricing, errors, breakdown, unclassified, ...summary(rows) }
}

type Summary = Pick<ReturnType<typeof calculatePricing>, 'breakdown' | 'total'>

/** Seed the new inputs from current sales without carrying inactive targets into the submitted quote. */
export function switchPricing(draft: BidDraft, report: Summary, mode: PricingMode): BidDraft {
  if (mode === draft.pricing.mode) return draft
  const pricing: PricingDraft = { mode, gateway: '0', cloud: '0', service: '0', total: '0' }
  if (mode === 'total') pricing.total = report.total === null ? '' : String(report.total)
  for (const { category, total, listTotal, count } of report.breakdown) {
    if (mode === 'categoryTotal' && count) pricing[category] = total === null ? '' : String(total)
    if (mode === 'discount') {
      // A free or above-list subtotal cannot be represented as a valid discount. Require a choice instead of charging 100%.
      const rate = total !== null && listTotal ? Math.round(total / listTotal * 10000) / 100 : 100
      pricing[category] = rate > 0 && rate <= 100 ? String(rate) : ''
    }
  }
  return { ...draft, pricing }
}

/** Reset a category's input when its last product disappears. A newly populated subtotal needs confirmation. */
export function replaceProducts(draft: BidDraft, lines: BidLine[]): BidDraft {
  const pricing = { ...draft.pricing }
  if (pricing.mode !== 'total') {
    for (const category of categories) {
      if (!lines.some(line => line.category === category)) pricing[category] = pricing.mode === 'discount' ? '100' : '0'
      else if (pricing.mode === 'categoryTotal' && !draft.lines.some(line => line.category === category)) pricing[category] = ''
    }
  }
  return { ...draft, pricing, lines }
}

/** A margin is a one-time calculation, never a lock on future manual edits. */
export function priceByMargin(draft: BidDraft, category: QuoteCategory, target: string, text: Text): BidDraft {
  const margin = decimal(target, 2)
  if (margin === null || margin >= 100) throw Error(text('请填 0 至 99.99%，最多两位小数', 'Use 0–99.99%, up to two decimals.'))
  const { mode } = draft.pricing
  if (mode === 'total' || !draft.lines.some(line => line.category === category)) throw Error(text('请先选择有物料的分项', 'Choose a populated category first.'))
  if (mode === 'categoryTotal') {
    const cost = calculatePricing(draft, text).breakdown.find(row => row.category === category)!.costTotal
    if (cost === null) throw Error(text('请检查本类的采购单价和数量', 'Check the unit costs and quantities.'))
    const total = saleByMargin(cost, margin)
    if (total === null) throw Error(text('分项总价超过一万亿元', 'Subtotal exceeds one trillion.'))
    return { ...draft, pricing: { ...draft.pricing, [category]: String(total) } }
  }
  const rate = discount(draft.pricing[category])
  if (rate === null) throw Error(text('请先检查本类折扣率', 'Check the category discount.'))
  const lines = draft.lines.map((line, i) => {
    if (line.category !== category) return line
    const cost = price(line.costPrice)
    if (cost === null) throw Error(text(`请检查第 ${i + 1} 行采购单价`, `Check purchase price on line ${i + 1}.`))
    const result = originalPrice(cost, margin, rate)
    if (result === null) throw Error(text(`第 ${i + 1} 行原价超过 1 亿元，请调整毛利率或折扣率`,
      `List price exceeds 100 million on line ${i + 1}. Adjust margin or discount.`))
    return { ...line, listPrice: String(result) }
  })
  return { ...draft, lines }
}
