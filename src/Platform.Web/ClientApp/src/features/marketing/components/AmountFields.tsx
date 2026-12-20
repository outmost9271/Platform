import { SimpleGrid, Stack, Text, TextInput } from '@mantine/core'
import { useState, type ReactNode, type Ref } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { formatMoney } from '@Shared/utils/currency'
import { amountFromPercentage, ancestorsOf, parsePerformanceTarget, percentageOf, validPlanAmount, type AmountDraft, type Period } from '../model/plans'
import { usePlanLabels } from '../hooks/usePlanLabels'

export function PeriodGoal({ period, amount, forConversion = false }: {
  period: Period; amount: number; forConversion?: boolean
}) {
  const text = useBilingualText()
  const { periodLabel } = usePlanLabels()
  return <Text size="sm" c="dimmed">
    {periodLabel(period)} {text('商机金额目标：', 'opportunity goal: ')}{formatMoney(amount)}
    {forConversion && !amount && text('，无法换算百分比，请直接填写金额。', '. Enter an amount directly; a percentage is unavailable.')}
  </Text>
}

export function PerformanceNote() {
  const text = useBilingualText()
  return <Text size="sm" c="dimmed">{text('业绩按我负责且本期赢单的项目汇总，取最终审批通过的含税报价，不按回款计算。',
    'Sales include the final approved quotes, tax included, for projects I own and won this period, not payments received.')}</Text>
}

export function AmountFields({ period, parentAmount, value, change, submitted, amountRef, children }: {
  period: Period; parentAmount: number | null; value: AmountDraft; change: (next: AmountDraft) => void
  submitted: boolean; amountRef?: Ref<HTMLInputElement>; children?: ReactNode
}) {
  const text = useBilingualText()
  const parent = parentAmount === null ? undefined : ancestorsOf(period).at(-1)
  const label = {
    year: '', quarter: text('占年目标', 'Share of annual goal'),
    month: text('占季度目标', 'Share of quarterly goal'), week: text('占月目标', 'Share of monthly goal'),
  }[period.kind]
  const invalidRate = value.percentage !== undefined && !value.amount
  const [editingTarget, setEditingTarget] = useState(false)
  const target = parsePerformanceTarget(value.performanceTarget)
  return <Stack gap="xs" maw={children ? 840 : 600}>
    {parent && parentAmount !== null && <PeriodGoal period={parent} amount={parentAmount} forConversion />}
    <SimpleGrid type="container" cols={{ base: 1, '22rem': 2, '48rem': 4 }} spacing="sm">
      {children}
      <TextInput ref={amountRef} required inputMode="decimal" label={text('商机金额（元）', 'Opportunity amount (CNY)')}
        value={value.amount} onChange={(event) => change({ ...value, amount: event.currentTarget.value, percentage: undefined })}
        error={submitted && !invalidRate && !validPlanAmount(value.amount) &&
          text('请输入 0 至 9999999999.99 的金额，最多两位小数', 'Enter 0–9999999999.99 with up to two decimal places')} />
      {parent && <TextInput inputMode="decimal" label={label} rightSection="%" rightSectionPointerEvents="none" disabled={!parentAmount}
        value={value.percentage ?? percentageOf(value.amount, parentAmount)} onChange={(event) => {
          const percentage = event.currentTarget.value
          change({ ...value, percentage: percentage || undefined, amount: amountFromPercentage(percentage, parentAmount) })
        }} error={submitted && invalidRate && text('请输入非负百分比，最多四位小数', 'Enter a non-negative percentage with up to four decimal places')} />}
      <TextInput required inputMode="numeric" label={text('业绩目标（元）', 'Sales target (CNY)')}
        style={{ gridColumn: parent && !children ? '1 / -1' : undefined }} placeholder={text('请输入正整数', 'Enter a positive integer')}
        value={editingTarget || target === null ? value.performanceTarget : target.toLocaleString('zh-CN')}
        onFocus={() => setEditingTarget(true)} onBlur={() => {
          setEditingTarget(false)
          if (target !== null && value.performanceTarget !== String(target)) change({ ...value, performanceTarget: String(target) })
        }}
        onChange={(event) => change({ ...value, performanceTarget: event.currentTarget.value })}
        error={submitted && target === null && text('请输入 1 至 9,999,999,999 的正整数', 'Enter an integer from 1 to 9,999,999,999')} />
    </SimpleGrid>
    <PerformanceNote />
  </Stack>
}
