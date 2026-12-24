import { SimpleGrid, Stack, Text, TextInput } from '@mantine/core'
import type { Ref } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import {
  ancestorsOf, maxPlanAmount, monthlyShare, needsInput, percentageOf, sumOpportunityAmounts,
  validGrossProfitGoal, validPlanAmount, validWeeklyGoal, type Draft, type Period, type Plan,
} from '../model/plans'
import { usePlanLabels } from '../hooks/usePlanLabels'
import classes from '../Plans.module.css'

export function PeriodGoal({ period, amount }: { period: Period; amount: number }) {
  const text = useBilingualText()
  const { periodLabel, money } = usePlanLabels()
  return <Text size="sm" c="dimmed">
    {periodLabel(period)} {text('商机金额目标：', 'opportunity goal: ')}{money(amount)}
  </Text>
}

export function AmountFields({ period, parentAmount, plan, draft, change, submitted, firstField }: {
  period: Period; parentAmount: number | null; plan: Plan | null; draft: Draft; change: (next: Draft) => void
  submitted: boolean; firstField: Ref<HTMLInputElement>
}) {
  const text = useBilingualText()
  const { money } = usePlanLabels()
  const weekly = period.kind === 'week'
  const salesNote = text('业绩只统计我负责且本期完结的赢单项目，取生效报价的含税金额。',
    'Sales use the effective tax-inclusive quotes for projects I own that closed as won this period.')
  const profitNote = text('实际毛利与业绩统计同一批赢单项目，按每张生效报价的含税金额减去该单含税采购成本后汇总。',
    'Gross profit uses the same wins as sales. It sums each approved quote less its purchase cost, both including tax.')
  const error = (value: string) => submitted && !validPlanAmount(value) && text(`请输入 0 至 ${money(maxPlanAmount)}，最多六位小数`,
    'Enter 0–999999.999999 with up to six decimal places')
  const performance = <TextInput ref={firstField} required inputMode="decimal"
    label={weekly ? text('业绩目标（万元）', 'Performance goal (CNY 10,000)') : text('业绩金额（万元）', 'Performance amount (CNY 10,000)')}
    value={draft.performanceGoal} placeholder={weekly ? text('填写本周目标', 'Enter weekly goal') : text('填写业绩金额', 'Enter performance amount')}
    onChange={(event) => change({ ...draft, performanceGoal: event.currentTarget.value })} error={error(draft.performanceGoal)} />
  const grossProfit = <TextInput required inputMode="numeric" label={text('预估毛利（元）', 'Estimated gross profit (CNY)')}
    value={draft.grossProfitGoal} placeholder={text('填写正整数', 'Enter a positive integer')}
    onChange={(event) => change({ ...draft, grossProfitGoal: event.currentTarget.value })}
    error={submitted && !validGrossProfitGoal(draft.grossProfitGoal) && text('请输入 1 至 9,999,999,999 的正整数',
      'Enter a whole number from 1 to 9,999,999,999')} />
  if (!weekly) {
    const parent = ancestorsOf(period).at(-1)
    const share = percentageOf(draft.opportunityAmount, parentAmount)
    return <SimpleGrid type="container" cols={{ base: 1, '49em': 3 }} spacing="lg">
      <Stack gap="xs">
        {performance}
        <Text size="sm" c="dimmed">{salesNote}</Text>
      </Stack>
      <Stack gap="xs">
        {grossProfit}
        <Text size="sm" c="dimmed">{profitNote}</Text>
      </Stack>
      <Stack gap="xs">
        <TextInput required inputMode="decimal" label={text('商机金额（万元）', 'Opportunity amount (CNY 10,000)')}
          placeholder={text('填写商机金额', 'Enter opportunity amount')} value={draft.opportunityAmount}
          onChange={(event) => change({ ...draft, opportunityAmount: event.currentTarget.value })} error={error(draft.opportunityAmount)} />
        {parent && parentAmount !== null && <Stack gap={4}>
          <PeriodGoal period={parent} amount={parentAmount} />
          {share && <Text size="sm" c="dimmed">{period.kind === 'quarter' ? text('占年目标', 'Share of annual goal')
            : text('占季度目标', 'Share of quarterly goal')}：<Text span inherit fw={600} c="var(--mantine-color-text)">{share}%</Text></Text>}
        </Stack>}
      </Stack>
    </SimpleGrid>
  }
  const pendingTotal = (!plan || needsInput(plan)) && !draft.opportunityItems.length
  const actual = plan?.opportunities ?? []
  const actualAmount = sumOpportunityAmounts(actual)
  return <Stack gap="xs">
    <div className={classes.weeklyFields}>
      {performance}
      {grossProfit}
      <TextInput readOnly variant="unstyled" label={text('商机金额目标合计', 'Planned opportunity total')}
        value={pendingTotal ? '—' : money(sumOpportunityAmounts(draft.opportunityItems))}
        error={submitted && !validWeeklyGoal(draft.opportunityItems) && text('请检查商机明细金额及合计', 'Check planned amounts and their total')} />
      <TextInput readOnly variant="unstyled" label={text('实际商机数量', 'Actual opportunity count')} value={actual.length} />
      <TextInput readOnly variant="unstyled" label={text('实际商机金额', 'Actual opportunity amount')} value={money(actualAmount)} />
      <TextInput readOnly variant="unstyled" label={text('占月目标', 'Share of monthly goal')} value={monthlyShare(actualAmount, parentAmount).text} />
    </div>
    <Text size="sm" c="dimmed">{text('商机金额目标为计划明细合计，实际数量和金额按本周新建且由我负责的项目统计。',
      'The goal sums planned amounts. Actuals count projects created this week that you own.')}
      {parentAmount !== null && text(`周一所在月的商机目标：${money(parentAmount)}`,
        ` Opportunity target for the month this week starts in: ${money(parentAmount)}`)}</Text>
    <Text size="sm" c="dimmed">{salesNote} {profitNote}</Text>
  </Stack>
}
