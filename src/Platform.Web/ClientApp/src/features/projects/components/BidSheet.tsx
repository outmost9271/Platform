import { Anchor, Button, Group, SegmentedControl, Stack, Table, Text, Textarea, TextInput, Title } from '@mantine/core'
import { mdiCalculatorVariantOutline, mdiCashMinus, mdiChartLine, mdiPercentOutline, mdiReceiptTextOutline, mdiTagOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { MetricLabel } from '@Shared/ui/MetricDisplay'
import metrics from '@Shared/ui/MetricDisplay.module.css'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { formatDateTime } from '@Shared/utils/businessDate'
import { formatMoney } from '@Shared/utils/currency'
import type { ProjectDetail, ProjectQuote } from '../api/projectApi'
import { priceByMargin, type BidDraft, type BidReport } from '../model/bidDraft'
import { QuoteProducts } from './QuoteProducts'
import styles from './BidDesk.module.css'

interface PricingProps {
  draft: BidDraft
  report: BidReport
  attempted: boolean
  change?: (next: BidDraft) => void
}

const money = (amount: number | null) => amount === null ? '—' : formatMoney(amount)

export function QuoteShortcuts() {
  const text = useBilingualText()
  const sections = [
    ['basic', text('基本信息', 'Overview')], ['products', text('产品配置', 'Products')],
    ['pricing', text('价格折扣率信息', 'Pricing')], ['description', text('产品配置说明', 'Notes')],
    ['chain', text('合同链及利润分配', 'Contract chain')],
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

/** A one-time recalculation, not a second binding that overwrites later manual edits. */
export function MarginCalculator({ draft, change }: Required<Pick<PricingProps, 'draft' | 'change'>>) {
  const text = useBilingualText()
  const [target, setTarget] = useState('')
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)
  function calculate() {
    try {
      change(priceByMargin(draft, target, text))
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : text('无法计算原价', 'Could not calculate list prices.'))
      field.current?.focus()
    }
  }
  return <Stack gap={3}>
    <Group gap="xs">
      <Text component="label" htmlFor="target-margin" size="sm" fw={500}>{text('目标毛利率', 'Target margin')}</Text>
      <TextInput id="target-margin" ref={field} w="6.25rem" inputMode="decimal" placeholder="0–99.99" rightSection="%"
        value={target} onChange={event => { setTarget(event.currentTarget.value); setError('') }}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) calculate() }}
        error={Boolean(error)} aria-describedby={error ? 'margin-error' : 'margin-guide'} />
      <Button type="button" variant="light" disabled={!draft.lines.length} onClick={calculate}
        leftSection={<Icon path={mdiCalculatorVariantOutline} size={0.85} aria-hidden />}>
        {text('反算原价', 'Calculate list prices')}
      </Button>
    </Group>
    {error && <Text id="margin-error" size="xs" c="red" role="alert">{error}</Text>}
  </Stack>
}

function Pricing({ draft, change, report }: PricingProps) {
  const text = useBilingualText()
  const { listTotal, costTotal, total, profit, discountError } = report
  const figures = [
    { icon: mdiCashMinus, label: text('采购成本', 'Cost'), value: money(costTotal) },
    { icon: mdiTagOutline, label: text('原价合计', 'List total'), value: money(listTotal) },
    { icon: mdiReceiptTextOutline, label: text('含税报价', 'Quote incl. tax'), value: money(total), primary: true },
    { icon: mdiChartLine, label: text('我司毛利', 'Our profit'), value: money(profit?.amount ?? null), risk: profit && profit.amount < 0 },
    { icon: mdiPercentOutline, label: text('实际毛利率', 'Actual margin'), value: profit?.margin ?? '—', risk: profit && profit.amount < 0 },
  ]
  return <Stack gap="sm">
    <Group justify="space-between">
      <Title order={2} fz="var(--app-section-title-size)">{text('价格折扣率信息', 'Pricing and discount')}</Title>
      <Group gap="xs">
        <Text component="label" htmlFor="quote-discount" size="sm" fw={500}>{text('整单折扣率', 'Discount factor')}</Text>
        {change ? <TextInput id="quote-discount" w="6.5rem" rightSection="%" inputMode="decimal" value={draft.discountRate}
          data-bid-invalid={discountError ? '' : undefined} aria-describedby={discountError ? 'discount-error' : 'margin-guide'}
          error={Boolean(discountError)} onChange={event => change({ ...draft, discountRate: event.currentTarget.value })} />
          : <Text fw={600} size="sm">{draft.discountRate}%</Text>}
      </Group>
    </Group>
    {discountError && <Text id="discount-error" role="alert" c="red" size="sm" ta="end">{discountError}</Text>}
    <dl className={`${metrics.strip} ${styles.figures}`}>
      {figures.map(({ icon, label, value, primary, risk }) => <div key={label}>
        <dt><MetricLabel icon={icon}>{label}</MetricLabel></dt>
        <dd className={metrics.value} data-primary={primary} data-loss={risk}>
          {primary ? <output aria-label={label}>{value}</output> : value}
        </dd>
      </div>)}
    </dl>
    {change && <Text id="margin-guide" size="xs" c="dimmed">
      {text('折扣率 100% 表示不打折。反算会按当前折扣更新全部物料原价：采购单价 ÷（1 − 目标毛利率）÷ 折扣率。单价取到分，以实际毛利率为准。',
        '100% means no discount. Recalculate all list prices as cost ÷ (1 − target margin) ÷ discount factor. Prices round to cents; check the actual margin.')}
    </Text>}
    {profit && profit.amount < 0 && <Text role="status" c="red" size="sm">{text('含税报价低于采购成本，请核对价格。', 'The quote is below cost. Check your prices.')}</Text>}
  </Stack>
}

function ContractChain({ draft, change, report, attempted, customer }: PricingProps & { customer: string }) {
  const text = useBilingualText()
  const [reduction, setReduction] = useState<number | null>(null)
  const { partners } = draft
  const count = partners.length
  const layerLabel = text('下游渠道层数', 'Reseller tiers')
  const columns = [text('签约方', 'Seller'), text('采购金额', 'Purchase'), text('成交金额', 'Sale'), text('毛利', 'Profit'),
    text('毛利率', 'Margin'), text('渠道贡献', 'Contribution')]
  function resize(next: number) {
    change?.({ ...draft, partners: Array.from({ length: next }, (_, index) => partners[index] ?? { name: '', amount: '', contribution: '' }) })
    setReduction(null)
  }
  function select(value: string) {
    const next = Number(value)
    if (partners.slice(next).some(p => p.name || p.amount || p.contribution)) setReduction(next)
    else resize(next)
  }
  const levels = [{ purchase: report.costTotal, sale: report.total, profit: report.profit }, ...report.chain]
  const finalSale = levels[count].sale
  return <Stack gap="sm">
    <Group justify="space-between">
      <Title order={2} fz="var(--app-section-title-size)">{text('合同链及利润分配', 'Contract chain and profit')}</Title>
      {change && <Group gap="xs">
        <Text size="sm" fw={500}>{layerLabel}</Text>
        <SegmentedControl aria-label={layerLabel} value={String(count)} onChange={select}
          data={[{ value: '0', label: text('直签', 'Direct') }, '1', '2', '3', '4']} />
      </Group>}
    </Group>
    <div className={table.wide}>
      <BusinessTable layout="fixed" tabularNums aria-label={text('利润分配', 'Profit allocation')} horizontalSpacing="xs" className={styles.chain}>
        <Table.Thead><Table.Tr>{columns.map((label, i) => <Table.Th key={label} scope="col"
          w={['22%', '16%', '17%', '15%', '11%', '19%'][i]} ta={i > 0 && i < 5 ? 'end' : 'start'}>{label}</Table.Th>)}</Table.Tr></Table.Thead>
        <Table.Tbody>{levels.map(({ purchase, sale, profit }, i) => {
          const partner = partners[i - 1]
          const tier = text(`第 ${i} 层`, `Tier ${i}`)
          function field(key: keyof typeof partner, label: string, placeholder: string) {
            const error = attempted ? report.chain[i - 1].errors[key] : undefined
            return <TextInput aria-label={`${tier}${label}`} placeholder={placeholder} value={partner[key]} required
              inputMode={key === 'amount' ? 'decimal' : 'text'} error={error} data-bid-invalid={error ? '' : undefined}
              classNames={{ input: key === 'amount' ? styles.numeric : undefined }}
              onChange={event => change?.({ ...draft, partners: partners.map((row, j) =>
                j === i - 1 ? { ...row, [key]: event.currentTarget.value } : row) })} />
          }
          return <Table.Tr key={i}>
            <Table.Td className={table.primary}>{!i ? <Text size="sm" fw={600}>{text('我司', 'Our company')}</Text> :
              change ? field('name', text('渠道名称', ' reseller'), text('渠道名称', 'Reseller')) : partner.name}
              <Text size="xs" c="dimmed" mt={3}>{i === count ? text('与客户签约', 'Sells to customer') : i === 0
                ? text('与首层渠道签约', 'Sells to first reseller') : tier}</Text>
            </Table.Td>
            <Table.Td data-label={columns[1]} ta="end">{money(purchase)}</Table.Td>
            <Table.Td data-label={columns[2]} ta="end">{i && change ? field('amount', columns[2], text('含税金额', 'Incl. tax')) : money(sale)}</Table.Td>
            <Table.Td data-label={columns[3]} ta="end" data-loss={profit && profit.amount < 0}>{money(profit?.amount ?? null)}</Table.Td>
            <Table.Td data-label={columns[4]} ta="end" data-loss={profit && profit.amount < 0}>{profit?.margin ?? '—'}</Table.Td>
            <Table.Td data-label={columns[5]}>{i === 0 ? '—' : change ? field('contribution', columns[5], text('如实施交付', 'e.g. delivery')) : partner.contribution}</Table.Td>
          </Table.Tr>
        })}</Table.Tbody>
      </BusinessTable>
    </div>
    <Group justify="space-between" gap="sm">
      <Text size="sm" c="dimmed">{text('最终客户：', 'End customer: ')}{customer}</Text>
      <Text size="sm">{text('客户成交价（含税）', 'End price incl. tax')}　<strong>{money(finalSale)}</strong></Text>
    </Group>
    {reduction !== null && <DraggableModal opened title={text('减少渠道层数？', 'Remove tiers?')} size="sm" onClose={() => setReduction(null)}>
      <Stack><Text size="sm">{text(`将移除最后 ${count - reduction} 层的渠道和成交金额。`, `Remove the last ${count - reduction} reseller entries and amounts.`)}</Text>
        <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={() => setReduction(null)} submitColor="red"
          submitLabel={text('确认移除', 'Remove')} onSubmitClick={() => resize(reduction)} /></Stack>
    </DraggableModal>}
  </Stack>
}

export function BidSheet({ project, quote, onImport, ...props }: PricingProps & {
  project: ProjectDetail; quote: ProjectQuote; onImport?: () => void
}) {
  const text = useBilingualText()
  const { draft, report, change, attempted } = props
  const submitted = quote.status !== 'draft'
  const customer = submitted ? quote.customerName : project.customerName
  const description = text('产品配置说明', 'Configuration notes')
  return <>
    <section id="quote-basic" tabIndex={-1} className={styles.section}>
      <Title order={2} fz="var(--app-section-title-size)">{text('基本信息', 'Overview')}</Title>
      <dl className={styles.facts}>
        <div><dt>{submitted ? text('提交时项目名称', 'Project at submission') : text('项目名称', 'Project')}</dt><dd>{submitted ? quote.projectName : project.name}</dd></div>
        <div><dt>{text('客户', 'Customer')}</dt><dd>{customer}</dd></div>
        {submitted ? <>
          <div><dt>{text('提交人', 'Submitted by')}</dt><dd>{quote.submittedByName}</dd></div>
          <div><dt>{text('提交时间', 'Submitted at')}</dt><dd>{formatDateTime(quote.submittedAt)}</dd></div>
        </> : <>
          <div><dt>{text('负责销售', 'Sales owner')}</dt><dd>{project.ownerName}</dd></div>
          <div><dt>{text('预签日期', 'Expected signing')}</dt><dd>{project.expectedSigningDate}</dd></div>
        </>}
      </dl>
    </section>
    <section id="quote-products" tabIndex={-1} className={styles.section}>
      <QuoteProducts lines={draft.lines} rows={report.rows} attempted={attempted} onImport={onImport}
        onChange={change && (lines => change({ ...draft, lines }))} />
      {attempted && report.totalError && <Text tabIndex={-1} role="alert" data-bid-invalid c="red" size="sm">
        {report.totalError}
      </Text>}
    </section>
    <section id="quote-pricing" tabIndex={-1} className={styles.section}><Pricing {...props} /></section>
    <section id="quote-description" tabIndex={-1} className={styles.section}>
      <Title order={2} fz="var(--app-section-title-size)">{description}</Title>
      {change ? <Textarea aria-label={description} value={draft.note} autosize minRows={2} maxRows={10}
        placeholder={text('填写配置要求、交付范围或服务期限', 'Configuration requirements, delivery scope or service terms')}
        error={report.noteError} data-bid-invalid={report.noteError ? '' : undefined}
        onChange={event => change({ ...draft, note: event.currentTarget.value })} /> :
        <Text size="sm" className={styles.prose} c={draft.note ? undefined : 'dimmed'}>{draft.note || text('未填写', 'Not provided')}</Text>}
    </section>
    <section id="quote-chain" tabIndex={-1} className={styles.section}><ContractChain {...props} customer={customer} /></section>
  </>
}
