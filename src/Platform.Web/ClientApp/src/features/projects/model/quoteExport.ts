import type { ContractRow, ProjectQuote, QuoteLine } from '../api/projectApi'
import type { BidReport } from './bidDraft'
import type { QuoteImport } from './quoteWorkbook'

export const quoteFilename = '05_合同产品清单.xlsx'
export const columnWidths = [8, 34, 34, 12, 12, 16, 16, 16, 45]
export const quoteHeadings = ['项目', '名称', '产品说明', '数量', '单位', '单价（元）', '小计（元）', '适用税率（%）', '备注']
export type SalesRow = ContractRow & { unitPrice?: number; amount?: number }
export interface ExternalQuote {
  hasLayout: boolean
  rows: SalesRow[]
  total: number
}

// Manual quotes have no source rows. Use the same nine columns, with no internal notes or contract metadata.
function materialRows(lines: QuoteLine[]): ContractRow[] {
  const rows: ContractRow[] = []
  let group = 0, item = 0
  for (const [i, line] of lines.entries()) {
    if (!i || lines[i - 1].groupKey !== line.groupKey) {
      rows.push({ kind: 'group', number: String(++group), name: line.product, specification: '', quantity: '', unit: '',
        taxRate: '', remark: '', height: null, merged: true })
      item = 0
    }
    rows.push({ kind: 'item', number: `${group}.${++item}`, name: line.name, specification: line.specification,
      quantity: String(line.quantity), unit: line.unit, taxRate: line.taxRate, remark: '', height: null, merged: false })
  }
  return rows
}

/** Project only sales prices onto the original priced rows, never onto the accompanying service descriptions. */
export function externalQuote(quote: ProjectQuote, draft?: BidReport): ExternalQuote | null {
  const current = quote.status === 'draft' ? draft : undefined
  const data = current ? current.input : quote
  const total = current ? current.total : quote.total
  if (!data?.lines.length || total === null || !Number.isFinite(total) || total <= 0) return null
  const { lines } = data
  const rows: SalesRow[] = []
  let index = 0, cents = 0
  for (const row of data.contractRows ?? materialRows(lines)) {
    if (row.kind !== 'item') {
      rows.push(row)
      continue
    }
    const line = lines[index++]
    if (!line || row.name.trim() !== line.name.trim()) return null
    const { unitPrice, amount } = line
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(amount) || amount < 0) return null
    rows.push({ ...row, unitPrice, amount })
    // Allocated amounts are authoritative; the displayed unit price may be rounded.
    cents += Math.round(amount * 100)
  }
  if (index !== lines.length || cents !== Math.round(total * 100)) return null
  return { rows, total, hasLayout: !!data.contractRows }
}

// Recover the original non-price rows for older quotes without reimporting cost or resetting any edits.
// Never match by row count alone: a misplaced price can be more damaging than a failed export.
export function applyContractLayout(quote: ExternalQuote, source: QuoteImport): ExternalQuote | null {
  const prices: Pick<SalesRow, 'unitPrice' | 'amount'>[] = []
  let product = '', group = 0
  for (const row of quote.rows) {
    if (row.kind === 'group') {
      product = row.name.trim()
      group++
    }
    if (row.kind !== 'item') continue
    const item = source.lines[prices.length]
    if (!item || item.groupKey !== group || item.product !== product || item.name !== row.name.trim() ||
        item.specification !== row.specification.trim() || item.unit !== row.unit.trim() || Number(item.quantity) !== Number(row.quantity) ||
        item.taxRate !== row.taxRate.trim()) return null
    prices.push({ unitPrice: row.unitPrice, amount: row.amount })
  }
  if (prices.length !== source.lines.length) return null
  let index = 0
  const rows = source.contractRows.map(row => row.kind === 'item' ? { ...row, ...prices[index++] } : row)
  return { rows, total: quote.total, hasLayout: true }
}

// Cached display for viewers that do not evaluate the template's Chinese currency formula.
export function capitalAmount(total: number) {
  const numbers = '零壹贰叁肆伍陆柒捌玖'
  const cents = Math.round(total * 100)
  const integer = String(Math.floor(cents / 100))
  let result = '', pendingZero = false
  for (let i = 0; i < integer.length; i++) {
    const digit = Number(integer[i])
    const power = integer.length - i - 1
    if (digit) {
      if (pendingZero) result += '零'
      result += numbers[digit] + ['', '拾', '佰', '仟'][power % 4]
      pendingZero = false
    } else if (result) pendingZero = true
    if (power && power % 4 === 0 && /[1-9]/.test(integer.slice(Math.max(0, i - 3), i + 1))) {
      result += ['', '万', '亿', '万亿'][power / 4]
    }
  }
  const jiao = Math.floor(cents / 10) % 10, fen = cents % 10
  return `${result || '零'}圆${jiao ? `${numbers[jiao]}角` : fen && result ? '零' : ''}${fen ? `${numbers[fen]}分` : '整'}`
}
