import { Button, Group, SegmentedControl, Stack, Table, Text, TextInput, Title } from '@mantine/core'
import { mdiCalculatorVariantOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { formatMoney } from '@Shared/utils/currency'
import type { PricingMode, QuoteCategory } from '../api/projectApi'
import type { BidDraft, BidReport } from '../model/bidDraft'
import { categoryLabel, priceByMargin, switchPricing } from '../model/quotePricing'
import styles from './BidDesk.module.css'

interface PricingProps {
  draft: BidDraft
  report: BidReport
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

export function QuotePricing({ draft, report, change }: PricingProps) {
  const text = useBilingualText()
  const { mode } = draft.pricing
  const labels: Record<PricingMode, string> = {
    discount: text('分项折扣报价', 'By discount'), categoryTotal: text('分项总价报价', 'By subtotal'), total: text('总价报价', 'Project total'),
  }
  const canCalculate = change && mode !== 'total'
  const columns = {
    cost: text('采购成本', 'Cost'), list: text('原厂原价合计', 'Vendor list total'), rate: text('原厂折扣率', 'Vendor factor'),
    sale: text('分项总价', 'Subtotal'), margin: text('实际毛利率', 'Margin'), target: text('目标毛利率', 'Target margin'),
  }
  function factor(category: QuoteCategory, label: string) {
    const { rates } = draft.pricing
    const error = report.rateErrors[category]
    if (!change) return rates[category]
    return <TextInput aria-label={label + columns.rate} placeholder="0.001–1" inputMode="decimal" error={error}
      aria-describedby="vendor-guide" data-bid-invalid={error ? '' : undefined}
      classNames={{ input: styles.numeric, error: styles.pricingError }} value={rates[category]}
      onChange={event => change({ ...draft, pricing: { ...draft.pricing, rates: { ...rates, [category]: event.currentTarget.value } } })} />
  }
  function input(key: QuoteCategory | 'total', label: string) {
    const error = report.pricingErrors[key]
    return <TextInput aria-label={label} inputMode="decimal" error={error} data-bid-invalid={error ? '' : undefined}
      classNames={{ input: styles.numeric, error: styles.pricingError }} value={draft.pricing[key]}
      rightSection={text('元', '¥')} onChange={event => change?.({ ...draft,
        pricing: { ...draft.pricing, [key]: event.currentTarget.value } })} />
  }
  return <Stack gap="sm">
    <Group justify="space-between">
      <Title order={2} fz="var(--app-section-title-size)">{text('价格折扣率信息', 'Pricing and discount')}</Title>
      <Group gap="xs">
        {mode === 'total' && change && <Group gap="xs" wrap="nowrap" align="flex-start">
          <Text size="sm" pt={7} fw={500}>{text('项目总价', 'Project total')}</Text>
          <div className={styles.projectPrice}>{input('total', text('项目总价', 'Project total'))}</div>
        </Group>}
        {change ? <SegmentedControl<PricingMode> aria-label={text('报价方式', 'Pricing mode')} value={mode}
          data={(['discount', 'categoryTotal', 'total'] as const).map(value => ({ value, label: labels[value] }))}
          onChange={next => change(switchPricing(draft, report, next))} /> : <Text size="sm" c="dimmed">{labels[mode]}</Text>}
      </Group>
    </Group>
    <Text id="vendor-guide" size="sm" c="dimmed">{text('原厂折扣率填 0.001 至 1，1 表示不打折。原厂原价＝原厂单价 ÷ 原厂折扣率，不影响我司报价。',
      'Enter the vendor factor from 0.001 to 1. Vendor list price = purchase price ÷ factor. Our sale price is independent.')}</Text>
    {report.unclassified > 0 && <Text size="sm" role="status" c="orange">
      {text(`还有 ${report.unclassified} 组产品未分类。请先在产品配置中选择分类，再核对报价。`,
        `Select categories for ${report.unclassified} remaining product groups before reviewing prices.`)}
    </Text>}
    <div className={table.wide}>
      <BusinessTable aria-label={text('分类报价', 'Pricing by category')} layout="fixed" tabularNums
        className={styles.pricing} horizontalSpacing="xs" verticalSpacing="xs">
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w="13%">{text('产品分类', 'Category')}</Table.Th>
          <Table.Th scope="col" ta="end">{columns.cost}</Table.Th>
          <Table.Th scope="col" ta="end" w="13%">{columns.rate}</Table.Th>
          <Table.Th scope="col" ta="end">{columns.list}</Table.Th>
          <Table.Th scope="col" ta="end" w="17%">{columns.sale}</Table.Th>
          <Table.Th scope="col" ta="end" w="11%">{columns.margin}</Table.Th>
          {canCalculate && <Table.Th scope="col" ta="end" w="14.5rem">{columns.target}</Table.Th>}
        </Table.Tr></Table.Thead>
        <Table.Tbody>{report.breakdown.map(({ category, count, costTotal, listTotal, total, profit }) => {
          const label = categoryLabel(category, text)
          return <Table.Tr key={category} className={!count ? styles.secondary : undefined}>
            <Table.Td className={table.primary} fw={600}>{label}</Table.Td>
            <Table.Td data-label={columns.cost} ta="end">{money(costTotal)}</Table.Td>
            <Table.Td data-label={columns.rate} ta="end">{count ? factor(category, label) : '—'}</Table.Td>
            <Table.Td data-label={columns.list} ta="end">{money(listTotal)}</Table.Td>
            <Table.Td data-label={columns.sale} ta="end" fw={600}>{count && mode === 'categoryTotal' && change
              ? input(category, label + columns.sale) : money(total)}</Table.Td>
            <Table.Td data-label={columns.margin} ta="end" data-loss={profit && profit.amount < 0}>{profit?.margin ?? '—'}</Table.Td>
            {canCalculate && <Table.Td data-label={columns.target} ta="end" className={table.full}>
              {count ? <MarginCalculator key={mode} category={category} draft={draft} change={change} /> : '—'}
            </Table.Td>}
          </Table.Tr>
        })}</Table.Tbody>
      </BusinessTable>
    </div>
    {change && <Text id="margin-guide" size="xs" c="dimmed">{mode === 'discount'
      ? text('按目标毛利率计算本类我司报价单价＝原厂单价 ÷（1 − 目标毛利率），也可在产品配置中手填我司报价单价。',
        'Our unit price = vendor unit price ÷ (1 − target margin). You can also enter our price manually.')
      : mode === 'categoryTotal'
        ? text('各类报价按本类采购成本比例分摊。计算总价仅更新本类，以分摊后的小计为准。',
          'Allocate within each category by purchase cost. Recalculate one subtotal at a time. Rounded unit prices are indicative.')
        : text('项目总价按全部物料的采购成本比例分摊。单价取到分，以分摊后的小计为准。',
          'Allocate across all items by purchase cost. Rounded unit prices are indicative.')}
    </Text>}
  </Stack>
}
