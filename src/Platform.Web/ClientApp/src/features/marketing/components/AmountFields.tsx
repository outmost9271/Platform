import { SimpleGrid, Stack, Text, TextInput } from '@mantine/core'
import type { ReactNode, Ref } from 'react'
import { validOpportunityAmount } from '@Features/projects/public/opportunity'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { formatMoney } from '@Shared/utils/currency'
import { amountFromPercentage, percentageOf, periodFor, type AmountDraft, type Period } from '../model/plans'
import { usePlanLabels } from '../hooks/usePlanLabels'

export function PeriodGoal({ period, amount, forConversion = false }: {
  period: Period; amount: number | null; forConversion?: boolean
}) {
  const text = useBilingualText()
  const { periodLabel } = usePlanLabels()
  return <Text size="sm" c="dimmed">
    {periodLabel(period)} {text('商机金额目标：', 'opportunity goal: ')}{amount == null ? '—' : formatMoney(amount)}
    {forConversion && !amount && text('，无法换算百分比，请直接填写金额。', '. Enter an amount directly; a percentage is unavailable.')}
  </Text>
}

export function AmountFields({ period, parentAmount, value, change, submitted, amountRef, children }: {
  period: Period; parentAmount: number | null; value: AmountDraft; change: (next: AmountDraft) => void
  submitted: boolean; amountRef?: Ref<HTMLInputElement>; children?: ReactNode
}) {
  const text = useBilingualText()
  const parent = period.kind === 'year' ? null : periodFor(
    period.kind === 'quarter' ? 'year' : period.kind === 'month' ? 'quarter' : 'month', period.start)
  const label = {
    year: '', quarter: text('占年目标', 'Share of annual goal'),
    month: text('占季度目标', 'Share of quarterly goal'), week: text('占月目标', 'Share of monthly goal'),
  }[period.kind]
  const invalidRate = value.percentage !== undefined && !value.amount
  return <Stack gap="xs" maw={children ? 840 : 600}>
    {parent && <PeriodGoal period={parent} amount={parentAmount} forConversion />}
    <SimpleGrid cols={children ? 3 : parent ? 2 : 1} spacing="sm">
      {children}
      <TextInput ref={amountRef} required inputMode="decimal" label={text('商机金额（元）', 'Opportunity amount (CNY)')}
        value={value.amount} onChange={(event) => change({ amount: event.currentTarget.value, percentage: undefined })}
        error={submitted && !invalidRate && !validOpportunityAmount(value.amount) &&
          text('请输入 0 至 9999999999.99 的金额，最多两位小数', 'Enter 0–9999999999.99 with up to two decimal places')} />
      {parent && <TextInput inputMode="decimal" label={label} rightSection="%" rightSectionPointerEvents="none" disabled={!parentAmount}
        value={value.percentage ?? percentageOf(value.amount, parentAmount)} onChange={(event) => {
          const percentage = event.currentTarget.value
          change({ percentage: percentage || undefined, amount: amountFromPercentage(percentage, parentAmount) })
        }} error={submitted && invalidRate && text('请输入非负百分比，最多四位小数', 'Enter a non-negative percentage with up to four decimal places')} />}
    </SimpleGrid>
  </Stack>
}
