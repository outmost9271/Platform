import { Badge, Button, Group, SegmentedControl, Stack, Table, Text, TextInput, Title } from '@mantine/core'
import { mdiCalculatorVariantOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { formatMoney } from '@Shared/utils/currency'
import type { PricingMode, QuoteCategory } from '../api/projectApi'
import type { BidDraft, BidReport } from '../model/bidDraft'
import { categories, categoryLabel, priceByMargin, switchPricing } from '../model/quotePricing'
import styles from './BidDesk.module.css'

interface PricingProps {
  draft: BidDraft
  report: BidReport
  attempted: boolean
  change?: (next: BidDraft) => void
}

const money = (value: number | null) => value === null ? '—' : formatMoney(value)

function MarginCalculator({ category, draft, change }: {
  category: QuoteCategory; draft: BidDraft; change: (next: BidDraft) => void
}) {
  const text = useBilingualText()
  const [target, setTarget] = useState('')
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const label = categoryLabel(category, text)
  const action = draft.pricing.mode === 'discount' ? text('计算报价', 'Set prices') : text('计算总价', 'Set subtotal')
  function calculate() {
    try {
      change(priceByMargin(draft, category, target, text))
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : text('无法计算', 'Calculation failed.'))
      field.current?.focus()
    }
  }
  return <Stack gap={4}>
    <Group gap="xs" wrap="nowrap" justify="flex-end">
      <TextInput ref={field} aria-label={label + text('目标毛利率', ' target margin')} w="6.25rem" miw={0} inputMode="decimal"
        rightSection="%" value={target} onChange={event => { setTarget(event.currentTarget.value); setError('') }}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) calculate() }}
        error={Boolean(error)} aria-describedby={error ? `margin-error-${category}` : 'margin-guide'} />
      <Button type="button" variant="light" px="xs" onClick={calculate} aria-label={`${label} · ${action}`}
        leftSection={<Icon path={mdiCalculatorVariantOutline} size={0.8} aria-hidden />}>{action}</Button>
    </Group>
    {error && <Text id={`margin-error-${category}`} size="xs" c="red" role="alert">{error}</Text>}
  </Stack>
}

export function QuotePricing({ draft, report, attempted, change }: PricingProps) {
  const text = useBilingualText()
  const { mode, rates } = draft.pricing
  const labels: Record<PricingMode, string> = {
    discount: text('按销售单价', 'Unit price'), categoryTotal: text('按分类总价', 'Category total'), total: text('按整单总价', 'Quote total'),
  }
  // An explicit sales price replaces a pending chain adjustment. Recording a vendor discount must not.
  const reprice = change && ((next: BidDraft) => change({ ...next, companyIssue: undefined }))
  const canCalculate = Boolean(reprice && mode !== 'total')
  const columns = {
    cost: text('采购成本', 'Purchase cost'),
    sale: text('分类报价', 'Category quote'),
    profit: text('毛利金额', 'Gross profit'),
    margin: text('毛利率', 'Gross margin'),
    target: text('目标毛利率测算', 'Target margin'),
  }

  function amountInput(key: QuoteCategory | 'total', label: string) {
    const rawError = report.pricingErrors[key]
    const showError = attempted || draft.pricing[key].trim() !== ''
    return <TextInput aria-label={label} inputMode="decimal"
      error={showError ? rawError : undefined} data-bid-invalid={rawError ? '' : undefined}
      classNames={{ input: styles.numeric, error: styles.pricingError }} value={draft.pricing[key]}
      rightSection={text('元', '¥')} onChange={event => reprice?.({ ...draft,
        pricing: { ...draft.pricing, [key]: event.currentTarget.value } })} />
  }

  return <Stack gap="sm">
    <Group justify="space-between" wrap="wrap" gap="sm">
      <Title order={2} fz="var(--app-section-title-size)">{text('计价方式与分类汇总', 'Pricing and category summary')}</Title>
      {reprice ? <SegmentedControl<PricingMode> aria-label={text('计价方式', 'Pricing mode')} value={mode}
        data={(['discount', 'categoryTotal', 'total'] as const).map(value => ({ value, label: labels[value] }))}
        onChange={next => reprice(switchPricing(draft, report, next))} /> : <Badge size="lg" variant="light">{labels[mode]}</Badge>}
    </Group>
    {mode === 'total' && change && <div className={styles.totalBar}>
      <Group gap="xs" wrap="nowrap" align="flex-start">
        <Text size="sm" pt={7} fw={600}>{text('整单含税总价', 'Quote total incl. tax')}</Text>
        <div className={styles.projectPrice}>{amountInput('total', text('整单含税总价', 'Quote total incl. tax'))}</div>
      </Group>
      <Text size="xs" c="dimmed" pt={9}>
        {text('按全部物料的采购成本比例自动分摊至明细；单价舍入至分，合计以分摊小计为准。',
          'Allocated across all items by purchase cost. Rounded unit prices are indicative; totals follow allocated subtotals.')}
      </Text>
    </div>}
    {report.unclassified > 0 && <Text size="sm" role="status" c="orange">
      {text(`还有 ${report.unclassified} 组产品未选择分类，请先在产品明细中指定分类后再核对报价。`,
        `Select categories for ${report.unclassified} remaining product groups in Product items before reviewing prices.`)}
    </Text>}
    <div className={table.wide}>
      <BusinessTable aria-label={text('分类报价汇总', 'Pricing by category')} layout="fixed" tabularNums
        className={styles.pricing} horizontalSpacing="xs" verticalSpacing="xs">
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w={canCalculate ? '16%' : '22%'}>{text('产品分类', 'Category')}</Table.Th>
          <Table.Th scope="col" ta="end" w={canCalculate ? undefined : '20%'}>{columns.cost}</Table.Th>
          <Table.Th scope="col" ta="end" w={canCalculate ? '18%' : '22%'}>{columns.sale}</Table.Th>
          <Table.Th scope="col" ta="end" w={canCalculate ? undefined : '20%'}>{columns.profit}</Table.Th>
          <Table.Th scope="col" ta="end" w={canCalculate ? '11%' : '16%'}>{columns.margin}</Table.Th>
          {canCalculate && <Table.Th scope="col" ta="end" w="15rem">{columns.target}</Table.Th>}
        </Table.Tr></Table.Thead>
        <Table.Tbody>{report.breakdown.map(({ category, count, costTotal, total, profit }) => {
          const label = categoryLabel(category, text)
          return <Table.Tr key={category} className={!count ? styles.secondary : undefined}>
            <Table.Td className={table.primary}>
              <Group gap={6} wrap="nowrap">
                <Text size="sm" fw={600}>{label}</Text>
                {count > 0 && <Text size="xs" c="dimmed">{text(`${count} 项`, `${count}`)}</Text>}
              </Group>
            </Table.Td>
            <Table.Td data-label={columns.cost} ta="end">{money(costTotal)}</Table.Td>
            <Table.Td data-label={columns.sale} ta="end" fw={600}>{count && mode === 'categoryTotal' && change
              ? amountInput(category, label + columns.sale) : money(total)}</Table.Td>
            <Table.Td data-label={columns.profit} ta="end" data-loss={profit && profit.amount < 0}>{money(profit?.amount ?? null)}</Table.Td>
            <Table.Td data-label={columns.margin} ta="end" data-loss={profit && profit.amount < 0}>{profit?.margin ?? '—'}</Table.Td>
            {canCalculate && <Table.Td data-label={columns.target} ta="end" className={table.full}>
              {count && reprice ? <MarginCalculator key={mode} category={category} draft={draft} change={reprice} /> : '—'}
            </Table.Td>}
          </Table.Tr>
        })}</Table.Tbody>
      </BusinessTable>
    </div>
    {change && mode !== 'total' && <Text id="margin-guide" size="xs" c="dimmed">{mode === 'discount'
      ? text('销售单价可在产品明细中手填，也可按采购单价 ÷（1 − 目标毛利率）计算。',
        'Calculate unit prices from target margin (purchase price ÷ (1 − target margin)), or enter quote unit prices directly in Product items.')
      : text('分类报价按本类采购成本比例分摊至明细。测算只更新当前分类，合计以销售小计为准。',
        'Each category quote is allocated across its items by purchase cost. Margin calculation updates one category at a time.')}
    </Text>}
    <div className={styles.vendorRates} role="group" aria-label={text('原厂折扣率', 'Vendor discount rate')}>
      <Group justify="space-between" gap="xs" wrap="wrap">
        <Text size="sm" fw={600}>{text('原厂折扣率', 'Vendor discount rate')}</Text>
        <Text id="vendor-guide" size="xs" c="dimmed">
          {text('仅作记录，不参与计价。填写 0.001 至 1，最多三位小数，1 表示不打折。',
            'Enter 0.001–1 (up to three decimals; 1 means no discount) per category. Recorded for reference only; not used in calculations.')}
        </Text>
      </Group>
      {change ? <div className={styles.rateGrid}>
        {categories.map(category => {
          const label = categoryLabel(category, text)
          const error = report.rateErrors[category]
          return <TextInput key={category} label={label} required
            aria-label={label + text('原厂折扣率', ' vendor discount rate')}
            placeholder="0.001–1" inputMode="decimal" error={error} aria-describedby="vendor-guide"
            data-bid-invalid={error ? '' : undefined}
            classNames={{ input: styles.numeric, error: styles.pricingError }} value={rates[category]}
            onChange={event => change({ ...draft, pricing: { ...draft.pricing, rates: { ...rates, [category]: event.currentTarget.value } } })} />
        })}
      </div> : <dl className={styles.rateGrid}>
        {categories.map(category => <div key={category} className={styles.rateReadonly}>
          <dt>{categoryLabel(category, text)}</dt>
          <dd>{rates[category]}</dd>
        </div>)}
      </dl>}
    </div>
  </Stack>
}
