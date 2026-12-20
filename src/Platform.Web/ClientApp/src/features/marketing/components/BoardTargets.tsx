import { ActionIcon, Anchor, Group, Progress, SegmentedControl, Text, Title, Tooltip } from '@mantine/core'
import { mdiInformationOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { TableTrigger } from '@Shared/ui/BusinessTable'
import { usePlanLabels } from '../hooks/usePlanLabels'
import {
  amountOf, elapsedPercent, percent, rateText, targetPeriods, weeklyOpportunityRates, type AmountKind, type BoardPeriods, type BoardPerson,
  type DetailKind, type Metrics, type TargetRange,
} from '../model/board'
import type { Period } from '../model/plans'
import { entryPath } from '../public/planLinks'
import classes from '../Board.module.css'

export type RangeSelection = { range: TargetRange; changeRange: (range: TargetRange) => void }
export type BoardTargetsProps = {
  person: BoardPerson
  periods: BoardPeriods
  today: string
  display: RangeSelection
  personal?: boolean
  open: (period: Period, dimension: DetailKind, trigger: HTMLButtonElement, source: string) => void
  returnTo?: string
}

export function PeriodCaption({ period, today }: { period: Period; today: string }) {
  const text = useBilingualText()
  const { periodLabel } = usePlanLabels()
  const elapsed = elapsedPercent(period, today)
  return <>
    <Text size="0.8125rem" c="dimmed">{periodLabel(period)}</Text>
    <Text size="0.8125rem" c="dimmed" ms="auto">{text(`时间进度 ${elapsed}%`, `Time elapsed ${elapsed}%`)}</Text>
  </>
}

export function BoardAmounts({ period, metrics, monthGoal, team, open, returnTo }: {
  period: Period; metrics: Metrics; monthGoal: number | null; team?: boolean; returnTo?: string
  open: (period: Period, dimension: AmountKind, trigger: HTMLButtonElement, source: string) => void
}) {
  const text = useBilingualText()
  const { boardAmount, targets, current } = usePlanLabels()
  function comparison(dimension: AmountKind) {
    if (period.kind === 'week' && dimension === 'opportunities') {
      const { share, countRate } = weeklyOpportunityRates(metrics.opportunities, monthGoal)
      const rateLabel = text('占月商机目标', 'Share of monthly opportunity target')
      const shareText = `${rateLabel} ${share.text}`
      const quantity = text(`数量达成率 ${rateText(countRate)}`, `Count attainment ${rateText(countRate)}`)
      return {
        label: current.week, goal: null, rate: share.rate, rateLabel, value: team ? shareText : share.text,
        balance: team ? quantity : rateLabel, description: team ? `${shareText} · ${quantity}` : shareText,
      }
    }
    const amount = amountOf(metrics[dimension])
    const goal = boardAmount(amount.goal).label
    const rate = percent(amount, 2)
    const gap = (Math.round(amount.goal * 100) - Math.round(amount.count * 100)) / 100
    const difference = boardAmount(Math.abs(gap)).label
    const balance = rate === null ? text('目标为零', 'Zero target')
      : gap > 0 ? text(`还差 ${difference}`, `${difference} to go`)
      : gap < 0 ? text(`超出 ${difference}`, `${difference} above target`)
      : text('已达标', 'Target met')
    return {
      label: targets[period.kind], goal, rate, rateLabel: text('达成率', 'Attainment'), value: rateText(rate), balance,
      description: text(`目标 ${goal}，达成率 ${rateText(rate)}`, `target ${goal}, attainment ${rateText(rate)}`),
    }
  }
  return (['opportunities', 'performance'] as const).map((dimension) => {
    const source = `${period.kind}-${dimension}-amount`
    const metric = dimension === 'opportunities' ? text('商机', 'Opportunity') : text('业绩', 'Sales')
    const { label, goal, rate, rateLabel, value, balance, description } = comparison(dimension)
    const subject = text(`${team ? '全组' : ''}${label}${metric}金额`, `${team ? 'Group ' : ''}${label} · ${metric} amount`)
    const completed = boardAmount(metrics[dimension].amount)
    return <div key={dimension} className={classes.amount}>
      <Text size="sm" className={classes.metric}>{text(`${metric}${team ? '完成' : '金额'}`, `${metric} amount`)}</Text>
      <Group className={classes.values} align="baseline" gap="xs">
        <TableTrigger className={classes.completed} aria-label={text(`查看${subject}明细`, `View details: ${subject}`)}
          aria-description={text(`已完成 ${completed.label}，${description}`, `Completed ${completed.label}, ${description}`)}
          data-autofocus={returnTo === source || undefined} onClick={(event) => open(period, dimension, event.currentTarget, source)}>
          {completed.value}{completed.unit && <Text span size={team ? 'sm' : 'md'} fw={500}>{completed.unit}</Text>}
        </TableTrigger>
        {goal && <Text size="sm" c="dimmed">{text(`目标 ${goal}`, `Target ${goal}`)}</Text>}
      </Group>
      {!team && rate !== null && <Progress.Root className={classes.track} size={5} bg="var(--app-list-pressed)">
        <Progress.Section value={Math.min(100, rate)} color="var(--mantine-color-anchor)" withAria={false}
          role="progressbar" aria-valuenow={Math.min(100, rate)} aria-valuetext={value}
          aria-label={`${subject} · ${rateLabel}`} />
      </Progress.Root>}
      <Text size="sm" className={classes.balance}>{balance}</Text>
      <Text size="sm" className={classes.rate} c="dimmed">{value}</Text>
    </div>
  })
}

export function BoardTargets({ person, periods, today, display, personal, open, returnTo }: BoardTargetsProps) {
  const text = useBilingualText()
  const { targets, action } = usePlanLabels()
  const title = personal ? text('我的目标', 'My targets') : text('目标概览', 'Target overview')
  const note = text('商机按本期新建项目的商机金额统计。本周商机金额与周一所属月的商机目标比较。业绩按本期赢单项目的最终审批含税报价统计。',
    'Opportunities use the amounts of projects created in the period. Weekly amounts are compared with the opportunity target for the month containing Monday. Sales use the final approved, tax-inclusive quotes of projects won in the period.')
  return <section aria-label={title}>
    <Group gap="xs" mb="xs">
      <Title order={personal ? 2 : 3} fz="lg" fw={600}>{title}</Title>
      <Tooltip label={note} multiline w={320} events={{ hover: true, focus: true, touch: true }}>
        <ActionIcon variant="transparent" c="dimmed" aria-label={text('目标统计说明', 'About target metrics')} aria-description={note}>
          <Icon path={mdiInformationOutline} size={0.8} aria-hidden />
        </ActionIcon>
      </Tooltip>
      <SegmentedControl<TargetRange> ms="auto" aria-label={text('目标周期', 'Target periods')}
        value={display.range} onChange={display.changeRange} data={[
          { value: 'weekMonth', label: text('周度与月度', 'Week & month') },
          { value: 'quarterYear', label: text('季度与年度', 'Quarter & year') },
        ]} />
    </Group>
    <div className={classes.targets}>{targetPeriods[display.range].map((kind) => {
      const period = periods[kind]
      const state = person[kind]
      const create = state.status === 'missing'
      return <div key={kind} role="group" aria-label={targets[kind]} className={classes.period}>
        <Group gap="xs" px="lg" pt="md" align="baseline">
          <Text fw={600}>{targets[kind]}</Text>
          <PeriodCaption period={period} today={today} />
          {state.closedAt && <Text size="xs" c="dimmed">{text('计划已完结 · 实时数据', 'Closed · live figures')}</Text>}
          {personal && !create && kind !== 'week' && (state.closedAt || period.end < today) &&
            <Anchor component={Link} size="sm" to={`${entryPath(period)}&review=1`}>
              {state.closedAt ? text('查看完结记录', 'View archive') : text('完结计划', 'Review and close')}
            </Anchor>}
        </Group>
        {state.metrics ? <div className={classes.amounts}>
          <BoardAmounts period={period} metrics={state.metrics} monthGoal={person.month.metrics?.opportunities.amountGoal ?? null}
            open={open} returnTo={returnTo} />
        </div> : <Group gap="xs" p="lg" flex={1}>
          <Text size="sm" c="dimmed">{create ? text('未创建', 'Not created') : state.closedAt ? text('未填报完结', 'Closed unfilled') : text('待填写', 'Pending')}</Text>
          {personal && kind !== 'week' && <Anchor component={Link} size="sm" to={entryPath(period, create)}>
            {create ? action(kind, '新建', 'New') : action(kind, '填写', 'Fill in')}
          </Anchor>}
        </Group>}
      </div>
    })}</div>
  </section>
}
