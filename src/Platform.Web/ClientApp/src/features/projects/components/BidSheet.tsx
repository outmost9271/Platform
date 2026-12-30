import { Alert, Anchor, Group, Stack, Text, Textarea, TextInput, Title } from '@mantine/core'
import { mdiCashMinus, mdiChartLine, mdiPercentOutline, mdiReceiptTextOutline } from '@mdi/js'
import type { ReactNode } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { MetricLabel } from '@Shared/ui/MetricDisplay'
import metrics from '@Shared/ui/MetricDisplay.module.css'
import { formatDateTime } from '@Shared/utils/businessDate'
import { formatMoney } from '@Shared/utils/currency'
import type { ProjectDetail, ProjectQuote } from '../api/projectApi'
import type { BidDraft, BidReport, SimpleBidDraft, SimpleBidReport } from '../model/bidDraft'
import { replaceProducts } from '../model/quotePricing'
import { ContractChain, type QuoteChannels } from './ContractChain'
import { QuotePricing } from './QuotePricing'
import { QuoteProducts } from './QuoteProducts'
import styles from './BidDesk.module.css'

interface SheetProps {
  draft: BidDraft
  report: BidReport
  attempted: boolean
  change?: (next: BidDraft) => void
}

const money = (amount: number | null) => amount === null ? '—' : formatMoney(amount)

export function QuoteShortcuts() {
  const text = useBilingualText()
  const sections = [
    ['overview', text('概览', 'Overview')], ['products', text('产品明细', 'Items')],
    ['pricing', text('计价与折扣', 'Pricing')], ['description', text('配置说明', 'Notes')],
    ['chain', text('合同链', 'Contract chain')],
  ]
  return <Group component="nav" gap="md" aria-label={text('快速定位', 'Jump to section')}>
    {sections.map(([id, label]) => <Anchor component="button" type="button" key={id} size="sm" c="dimmed"
      onClick={() => {
        const section = document.getElementById(`quote-${id}`)
        section?.focus({ preventScroll: true })
        section?.scrollIntoView({ block: 'start' })
      }}>{label}</Anchor>)}
  </Group>
}

type Figure = 'total' | 'costTotal' | 'profit' | 'margin'

function BidOverview({ project, quote, report, renderInput }: {
  project: ProjectDetail; quote: ProjectQuote; report: Pick<BidReport, 'total' | 'costTotal' | 'profit'>
  renderInput?: (field: Figure, label: string) => ReactNode
}) {
  const text = useBilingualText()
  const submitted = quote.status !== 'draft'
  const simple = quote.kind === 'simple'
  const { costTotal, total, profit } = report
  const figures = {
    total: { icon: mdiReceiptTextOutline, label: simple ? text('出货价格', 'Sale price') : text('含税报价', 'Quote incl. tax'), value: money(total) },
    costTotal: { icon: mdiCashMinus, label: simple ? text('拿货成本', 'Purchase cost') : text('采购成本', 'Purchase cost'), value: money(costTotal) },
    profit: { icon: mdiChartLine, label: text('毛利金额', 'Gross profit'), value: money(profit?.amount ?? null) },
    margin: { icon: mdiPercentOutline, label: text('毛利率', 'Gross margin'), value: profit?.margin ?? '—' },
  }
  const order: Figure[] = simple ? ['total', 'costTotal', 'profit', 'margin'] : ['costTotal', 'total', 'profit', 'margin']
  return (
    <section id="quote-overview" tabIndex={-1} aria-label={text('报价概览', 'Quote overview')} className={`${styles.section} ${styles.overview}`}>
      <dl className={styles.facts}>
        <div><dt>{submitted ? text('提交时项目名称', 'Project at submission') : text('项目名称', 'Project')}</dt><dd>{submitted ? quote.projectName : project.name}</dd></div>
        <div><dt>{text('客户', 'Customer')}</dt><dd>{submitted ? quote.customerName : project.customerName}</dd></div>
        {submitted ? <>
          <div><dt>{text('提交人', 'Submitted by')}</dt><dd>{quote.submittedByName}</dd></div>
          <div><dt>{text('提交时间', 'Submitted at')}</dt><dd>{formatDateTime(quote.submittedAt)}</dd></div>
        </> : <>
          <div><dt>{text('负责销售', 'Sales owner')}</dt><dd>{project.ownerName}</dd></div>
          <div><dt>{text('预签日期', 'Expected signing')}</dt><dd>{project.expectedSigningDate}</dd></div>
        </>}
      </dl>
      <dl className={`${metrics.strip} ${styles.figures}`}>
        {order.map(field => {
          const { icon, label, value } = figures[field]
          const loss = (field === 'profit' || field === 'margin') && profit && profit.amount < 0
          return <div key={field}>
            <dt><MetricLabel icon={icon}>{label}</MetricLabel></dt>
            <dd className={renderInput ? undefined : metrics.value} data-primary={field === 'total' || undefined} data-loss={loss}>
              {renderInput ? renderInput(field, label) : field === 'total' ? <output aria-label={label}>{value}</output> : value}
            </dd>
          </div>
        })}
      </dl>
      {profit && profit.amount < 0 && <Text role="status" c="red" size="sm">
        {simple ? text('出货价格低于拿货成本，请核对价格。', 'The sale price is below cost. Check your prices.')
          : text('含税报价低于采购成本，请核对价格。', 'The quote is below cost. Check your prices.')}
      </Text>}
    </section>
  )
}

export function SimpleBidSheet({ project, quote, draft, report, change, attempted }: {
  project: ProjectDetail; quote: ProjectQuote; draft: SimpleBidDraft; report: SimpleBidReport
  change?: (next: SimpleBidDraft) => void; attempted: boolean
}) {
  const text = useBilingualText()
  const { adjustment } = draft
  const values = {
    total: draft.total,
    costTotal: adjustment ? report.input?.costTotal.toString() ?? '' : draft.costTotal,
    profit: report.profit?.amount.toString() ?? '',
    margin: report.profit?.margin.slice(0, -1) ?? '',
  }
  function renderInput(field: Figure, label: string) {
    const editing = adjustment && adjustment.field === field
    const error = attempted ? report.errors[field] : undefined
    return <TextInput aria-label={label} inputMode="decimal" placeholder="—" classNames={{ input: styles.numeric }}
      rightSection={field === 'margin' ? '%' : text('元', 'CNY')} error={error} data-bid-invalid={error ? '' : undefined}
      value={editing ? adjustment.value : values[field]}
      onChange={event => {
        const value = event.currentTarget.value
        if (field === 'total') change?.({ ...draft, total: value })
        else if (field === 'costTotal') change?.({ total: draft.total, costTotal: value })
        else change?.({ ...draft, adjustment: { field, value } })
      }}
      onBlur={() => {
        if (editing && report.input) change?.({ total: draft.total, costTotal: String(report.input.costTotal) })
      }} />
  }
  return <>
    <BidOverview project={project} quote={quote} report={report} renderInput={change ? renderInput : undefined} />
    {change && <Text size="sm" c="dimmed">{text('修改毛利金额或毛利率时，出货价格不变，拿货成本自动换算到分。毛利率按实际金额计算。',
      'Changing profit or margin keeps the sale price fixed. Cost is rounded to cents and the actual margin is recalculated.')}</Text>}
    {quote.historicalReview && <Alert title={text('AI 助手手动补录', 'Entered manually by the AI assistant')}>
      <Stack gap="xs">
        <Text size="sm" className={styles.prose}>{quote.note}</Text>
        {quote.status === 'pending' && <Text size="sm" fw={600}>{text('请管理员到「报价审批」核价确认。',
          'An administrator must verify the price in Quote approvals.')}</Text>}
      </Stack>
    </Alert>}
  </>
}

export function BidSheet({ project, quote, channels, onImport, ...props }: SheetProps & {
  project: ProjectDetail; quote: ProjectQuote; channels: QuoteChannels; onImport?: () => void
}) {
  const text = useBilingualText()
  const { draft, report, change, attempted } = props
  const customer = quote.status !== 'draft' ? quote.customerName : project.customerName
  const description = text('产品配置说明', 'Configuration notes')
  return <>
    <BidOverview project={project} quote={quote} report={report} />
    <section id="quote-products" tabIndex={-1} className={styles.section}>
      <QuoteProducts lines={draft.lines} rows={report.rows} attempted={attempted} onImport={onImport}
        pricingMode={draft.pricing.mode}
        onChange={change && (lines => change(replaceProducts(draft, lines)))} />
      {attempted && report.totalError && <Text tabIndex={-1} role="alert" data-bid-invalid c="red" size="sm" mt="xs">
        {report.totalError}
      </Text>}
    </section>
    <section id="quote-pricing" tabIndex={-1} className={styles.section}>
      <QuotePricing {...props} />
    </section>
    <section id="quote-description" tabIndex={-1} className={styles.section}>
      <Title order={2} fz="var(--app-section-title-size)">{description}</Title>
      {change ? <Stack gap={4}>
        <Textarea aria-label={description} value={draft.note} autosize minRows={3} maxRows={10}
          placeholder={text('填写配置要求、交付范围或服务期限', 'Configuration requirements, delivery scope or service terms')}
          error={report.noteError} data-bid-invalid={report.noteError ? '' : undefined}
          onChange={event => change({ ...draft, note: event.currentTarget.value })} />
        <Text size="xs" c="dimmed" ta="end">{draft.note.length} / 4000</Text>
      </Stack> :
        <Text size="sm" className={styles.prose} c={draft.note ? undefined : 'dimmed'}>{draft.note || text('未填写', 'Not provided')}</Text>}
    </section>
    <section id="quote-chain" tabIndex={-1} className={styles.section}><ContractChain {...props} customer={customer} channels={channels} /></section>
  </>
}
