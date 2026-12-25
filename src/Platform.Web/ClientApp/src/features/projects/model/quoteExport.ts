import { getBusinessToday } from '@Shared/utils/businessDate'
import type { ChannelOption } from '@Features/channels/public/options'
import type { ProjectDetail, ProjectQuote, QuoteLine } from '../api/projectApi'
import type { BidReport } from './bidDraft'

type Text = (zh: string, en: string) => string
interface SalesItem extends Pick<QuoteLine, 'name' | 'specification' | 'quantity' | 'unit' | 'taxRate' | 'unitPrice' | 'amount'> {
  number: string
}
export interface ExternalQuote {
  project: string
  code: string
  recipient: string | null
  date: string
  groups: { product: string; items: SalesItem[] }[]
  total: number
}

// This is the only data passed to the preview and file writer. Never spread a quote, partner or material into it.
export function externalQuote(project: Pick<ProjectDetail, 'name' | 'customerName'>, quote: ProjectQuote,
  channels: { canRead: boolean; available?: ChannelOption[] }, draft?: BidReport): ExternalQuote | null {
  const submitted = quote.status !== 'draft'
  const current = submitted ? undefined : draft
  const lines = current ? current.input?.lines : quote.lines
  const total = current ? current.total : quote.total
  if (!lines?.length || total === null || !Number.isFinite(total) || total <= 0) return null
  const first = current ? current.input?.partners[0] : quote.partners[0]
  let recipient: string | null = submitted ? quote.customerName : project.customerName
  if (first) {
    // A hidden reseller is not a direct sale. Do not substitute the end customer for it.
    recipient = !channels.canRead ? null : current
      ? channels.available?.find(item => item.id === first.channelId)?.fullName ?? null
      : quote.partners[0].name
    if (channels.canRead && !recipient) return null
  }
  const groups: ExternalQuote['groups'] = []
  let cents = 0
  for (const [i, line] of lines.entries()) {
    const { name, specification, quantity, unit, taxRate, unitPrice, amount } = line
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(amount) || amount < 0) return null
    if (!i || lines[i - 1].groupKey !== line.groupKey) groups.push({ product: line.product, items: [] })
    const { items } = groups[groups.length - 1]
    items.push({ number: `${groups.length}.${items.length + 1}`, name, specification, quantity, unit, taxRate, unitPrice, amount })
    // Allocated amounts are authoritative; the displayed unit price may be rounded.
    cents += Math.round(amount * 100)
  }
  if (cents !== Math.round(total * 100)) return null
  return { project: submitted ? quote.projectName : project.name, code: quote.code, recipient, date: getBusinessToday(), groups, total }
}

export function quoteHeadings(text: Text) {
  return [text('序号', 'No.'), text('物料名称', 'Item'), text('规格说明', 'Description'), text('数量', 'Qty'),
    text('单位', 'Unit'), text('税率', 'Tax rate'), text('含税单价（元）', 'Unit price (CNY)'), text('含税小计（元）', 'Subtotal (CNY)')]
}

export function quoteFilename(quote: ExternalQuote, text: Text) {
  const title = `${text('报价单', 'Quotation')}-${quote.project}`.replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, '_')
  return `${Array.from(title).slice(0, 54).join('')}-${quote.code.replace(/[^A-Za-z0-9_-]/g, '_')}.xlsx`
}
