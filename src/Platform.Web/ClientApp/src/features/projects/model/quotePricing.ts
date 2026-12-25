import type { PricingMode, QuoteCategory, QuotePricing } from '../api/projectApi'
import type { BidDraft, BidLine } from './bidDraft'
import { allocatedUnitPrice, allocateTotal, computeGrossProfit, computeQuoteLineCents, saleByMargin } from './quoteMath'

type Text = (zh: string, en: string) => string
export const categories: readonly QuoteCategory[] = ['gateway', 'cloud', 'service']
export function categoryLabel(category: QuoteCategory, text: Text) {
  return { gateway: text('网关产品', 'Gateway'), cloud: text('大云产品', 'Cloud'), service: text('服务', 'Services') }[category]
}

export type PricingDraft = { mode: PricingMode; rates: Record<QuoteCategory, string> } & Record<QuoteCategory | 'total', string>
export const defaultPricing = (): PricingDraft => ({ mode: 'discount', gateway: '0', cloud: '0', service: '0', total: '0',
  rates: { gateway: '1', cloud: '1', service: '1' } })
const maxTotal = 1_000_000_000_000

// Never normalize blank amounts to zero or silently round an over-precise input.
export function decimal(raw: string, places: number) {
  const value = raw.trim()
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || (value.split('.')[1]?.length ?? 0) > places) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function vendorRate(value: string) {
  const factor = decimal(value, 3)
  return factor !== null && factor >= 0.001 && factor <= 1 ? factor : null
}

export function price(value: string) {
  const amount = decimal(value, 2)
  return amount !== null && amount <= 100_000_000 ? amount : null
}

interface Material {
  quantity: number | null
  cost: bigint | null
  sale: bigint | null
  unitPrice: number | null
  category: BidLine['category']
}

function sum(rows: Material[], field: 'sale' | 'cost') {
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
  const costTotal = sum(rows, 'cost'), total = sum(rows, 'sale')
  const profit = total !== null && costTotal !== null ? computeGrossProfit(total, costTotal) : null
  return { costTotal, total, profit, count: rows.length }
}

export function calculatePricing(draft: BidDraft, text: Text) {
  const { mode } = draft.pricing
  const pricing: QuotePricing = { mode, gateway: 0, cloud: 0, service: 0, total: 0, rates: { gateway: 1, cloud: 1, service: 1 } }
  const errors: Partial<Record<QuoteCategory | 'total', string>> = {}
  const rateErrors: Partial<Record<QuoteCategory, string>> = {}
  for (const category of categories) {
    const factor = vendorRate(draft.pricing.rates[category])
    if (factor === null) rateErrors[category] = text('请输入 0.001 至 1，最多三位小数', 'Use 0.001–1, up to three decimals.')
    else pricing.rates[category] = factor
  }
  const rows: Material[] = draft.lines.map(line => {
    const count = decimal(line.quantity, 3)
    const quantity = count !== null && count > 0 && count <= 1_000_000 ? count : null
    const buy = price(line.costPrice)
    const category = line.category
    const unitPrice = mode === 'discount' ? price(line.unitPrice) : null
    const subtotal = (value: number | null) => quantity !== null && value !== null ? computeQuoteLineCents(quantity, value) : null
    return { category, quantity, cost: subtotal(buy), sale: subtotal(unitPrice), unitPrice }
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
    // Actual purchase cost is already net of the vendor discount. It alone weights our sales allocations.
    if (scope.some(row => row.cost === null || !row.category)) return
    const allocation = allocateTotal(target, scope.map(row => row.cost!))
    if (!allocation) {
      errors[key] = text('采购成本为零，无法分摊正金额', 'Positive totals require a positive purchase cost.')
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
  } else if (mode === 'categoryTotal') {
    for (const category of categories) {
      const scope = byCategory(category)
      if (scope.length) distribute(scope, category)
    }
  }
  const breakdown = categories.map(category => ({ category, ...summary(byCategory(category)) }))
  const unclassified = new Set(draft.lines.filter(line => !line.category).map(line => line.groupKey)).size
  return { rows, pricing, errors, rateErrors, breakdown, unclassified, ...summary(rows) }
}

type Summary = Pick<ReturnType<typeof calculatePricing>, 'breakdown' | 'total'> & { rows: { unitPrice: number | null }[] }

/** Only sales inputs change modes. Vendor factors never depend on our sales price. */
export function switchPricing(draft: BidDraft, report: Summary, mode: PricingMode): BidDraft {
  if (mode === draft.pricing.mode) return draft
  const pricing = { ...defaultPricing(), mode, rates: draft.pricing.rates }
  if (mode === 'total') pricing.total = report.total === null ? '' : String(report.total)
  if (mode === 'categoryTotal') {
    for (const { category, total, count } of report.breakdown) {
      if (count) pricing[category] = total === null ? '' : String(total)
    }
  }
  const lines = mode === 'discount' ? draft.lines.map((line, i) => ({ ...line,
    unitPrice: report.rows[i].unitPrice === null ? line.unitPrice : String(report.rows[i].unitPrice),
  })) : draft.lines
  return { ...draft, pricing, lines }
}

// Only retain positional layout while the same items remain in the same groups. Never price a different row by accident.
function layoutFor(draft: BidDraft, lines: BidLine[]) {
  if (!draft.contractRows || lines.length !== draft.lines.length || lines.some((line, i) =>
    line.key !== draft.lines[i].key || line.groupKey !== draft.lines[i].groupKey)) return undefined
  let index = 0
  return draft.contractRows.map(row => {
    const before = draft.lines[index], next = lines[index]
    if (row.kind === 'group') return before.product === next.product ? row : { ...row, name: next.product }
    if (row.kind !== 'item') return row
    index++
    if (before === next) return row
    const quantityChanged = before.quantity !== next.quantity || before.unit !== next.unit
    return { ...row, name: before.name === next.name ? row.name : next.name,
      specification: before.specification === next.specification ? row.specification : next.specification,
      quantity: quantityChanged ? next.quantity : row.quantity, unit: quantityChanged ? next.unit : row.unit,
      merged: row.merged && !quantityChanged, taxRate: before.taxRate === next.taxRate ? row.taxRate : next.taxRate }
  })
}

export function replaceProducts(draft: BidDraft, lines: BidLine[]): BidDraft {
  const pricing = { ...draft.pricing }
  for (const category of categories) {
    if (!lines.some(line => line.category === category)) pricing[category] = '0'
    else if (pricing.mode === 'categoryTotal' && !draft.lines.some(line => line.category === category)) pricing[category] = ''
  }
  const manualSale = pricing.mode === 'discount' && lines.some((line, i) => line.key === draft.lines[i]?.key && line.unitPrice !== draft.lines[i].unitPrice)
  return { ...draft, pricing, lines, contractRows: layoutFor(draft, lines), companyIssue: manualSale ? undefined : draft.companyIssue }
}

/** Margin is a one-time calculation for our sales price only. */
export function priceByMargin(draft: BidDraft, category: QuoteCategory, target: string, text: Text): BidDraft {
  const margin = decimal(target, 2)
  if (margin === null || margin >= 100) throw Error(text('请填 0 至 99.99%，最多两位小数', 'Use 0–99.99%, up to two decimals.'))
  const { mode } = draft.pricing
  if (mode === 'total' || !draft.lines.some(line => line.category === category)) throw Error(text('请先选择有物料的分项', 'Choose a populated category first.'))
  if (mode === 'categoryTotal') {
    const cost = calculatePricing(draft, text).breakdown.find(row => row.category === category)!.costTotal
    if (cost === null) throw Error(text('请检查本类的采购单价和数量', 'Check the purchase prices and quantities.'))
    const total = saleByMargin(cost, margin)
    if (total === null) throw Error(text('分项总价超过一万亿元', 'Subtotal exceeds one trillion.'))
    return { ...draft, pricing: { ...draft.pricing, [category]: String(total) } }
  }
  const lines = draft.lines.map((line, i) => {
    if (line.category !== category) return line
    const cost = price(line.costPrice)
    if (cost === null) throw Error(text(`请检查第 ${i + 1} 行采购单价`, `Check purchase price on line ${i + 1}.`))
    const result = saleByMargin(cost, margin)
    if (result === null || result > 100_000_000) throw Error(text(`第 ${i + 1} 行销售单价超过 1 亿元，请调整毛利率`,
      `Sale price exceeds 100 million on line ${i + 1}. Adjust the margin.`))
    return { ...line, unitPrice: String(result) }
  })
  return { ...draft, lines }
}
