import { SimpleGrid, Stack, Text, TextInput } from '@mantine/core'
import type { Ref } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { formatMoney } from '@Shared/utils/currency'
import {
  ancestorsOf, monthlyShare, percentageOf, sumOpportunityAmounts, validPlanAmount, type Draft, type Period, type Plan,
} from '../model/plans'
import { usePlanLabels } from '../hooks/usePlanLabels'

export function PeriodGoal({ period, amount }: { period: Period; amount: number }) {
  const text = useBilingualText()
  const { periodLabel } = usePlanLabels()
  return <Text size="sm" c="dimmed">
    {periodLabel(period)} {text('商机金额目标：', 'opportunity goal: ')}{formatMoney(amount)}
  </Text>
}

export function PerformanceNote() {
  const text = useBilingualText()
  return <Text size="sm" c="dimmed">{text('业绩按我负责且本期赢单的项目汇总，取最终核准的含税报价。',
    'Sales use the final approved tax-inclusive quotes for projects I own and won this period.')}</Text>
}

export function AmountFields({ period, parentAmount, plan, draft, change, submitted, firstField }: {
  period: Period; parentAmount: number | null; plan: Plan | null; draft: Draft; change: (next: Draft) => void
  submitted: boolean; firstField: Ref<HTMLInputElement>
}) {
  const text = useBilingualText()
  const weekly = period.kind === 'week'
  const error = (value: string) => submitted && !validPlanAmount(value) && text('请输入 0 至 9999999999.99 的金额，最多两位小数',
    'Enter 0–9999999999.99 with up to two decimal places')
  const performance = <TextInput ref={firstField} required inputMode="decimal"
    label={weekly ? text('业绩目标（元）', 'Performance goal (CNY)') : text('业绩金额（元）', 'Performance amount (CNY)')}
    value={draft.performanceGoal} placeholder={weekly ? text('填写本周目标', 'Enter weekly goal') : text('填写业绩金额', 'Enter performance amount')}
    onChange={(event) => change({ ...draft, performanceGoal: event.currentTarget.value })} error={error(draft.performanceGoal)} />
  if (!weekly) {
    const parent = ancestorsOf(period).at(-1)
    const share = percentageOf(draft.opportunityAmount, parentAmount)
    return <Stack gap="sm" maw={720}>
      <SimpleGrid cols={2} spacing="md">
        {performance}
        <TextInput required inputMode="decimal" label={text('商机金额（元）', 'Opportunity amount (CNY)')}
          placeholder={text('填写商机金额', 'Enter opportunity amount')} value={draft.opportunityAmount}
          onChange={(event) => change({ ...draft, opportunityAmount: event.currentTarget.value })} error={error(draft.opportunityAmount)} />
      </SimpleGrid>
      <PerformanceNote />
      {parent && parentAmount !== null && <Stack gap={4}>
        <PeriodGoal period={parent} amount={parentAmount} />
        {share && <Text size="sm" c="dimmed">{period.kind === 'quarter' ? text('占年目标', 'Share of annual goal')
          : text('占季度目标', 'Share of quarterly goal')}：{share}%</Text>}
      </Stack>}
    </Stack>
  }
  const actual = plan?.opportunities ?? []
  const amount = sumOpportunityAmounts(actual)
  return <Stack gap="xs">
    <SimpleGrid cols={4} spacing="lg">
      {performance}
      <TextInput readOnly variant="unstyled" label={text('商机数量', 'Opportunity count')} value={actual.length} />
      <TextInput readOnly variant="unstyled" label={text('商机金额（元）', 'Opportunity amount (CNY)')} value={formatMoney(amount)} />
      <TextInput readOnly variant="unstyled" label={text('占月目标', 'Share of monthly goal')} value={monthlyShare(amount, parentAmount).text} />
    </SimpleGrid>
    <Text size="sm" c="dimmed">{text('商机数量和金额按本周新建且由我负责的项目统计。',
      'Actuals count projects created this week that you own.')}
      {parentAmount !== null && text(`周一所在月的商机目标：${formatMoney(parentAmount)}`,
        ` Opportunity target for the month this week starts in: ${formatMoney(parentAmount)}`)}</Text>
    <PerformanceNote />
  </Stack>
}
