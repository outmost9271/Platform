import { Group, Progress, Text } from '@mantine/core'
import { mdiArrowTopRight, mdiBullseyeArrow, mdiChartLine } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { TableTrigger } from '@Shared/ui/BusinessTable'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { boardMeasure, boardRateText, execution, type AmountKind, type Metrics } from '../model/board'
import type { Period } from '../model/plans'
import { BoardExecution } from './BoardExecution'
import classes from '../Board.module.css'

export const amountColumns = ['performance', 'opportunities'] as const

type TargetProps = {
  period: Period
  metrics: Metrics
  team?: boolean
  returnTo?: string
  open: (period: Period, dimension: AmountKind | 'execution', trigger: HTMLButtonElement, source: string) => void
}

export function BoardAmount({ metrics, dimension }: { metrics: Metrics; dimension: AmountKind }) {
  const { boardMoney } = usePlanLabels()
  const { amount, amountGoal } = metrics[dimension]
  return <span className={classes.pair}>
    <span>{boardMoney(amount, false)}</span><span className={classes.muted}> / {boardMoney(amountGoal)}</span>
  </span>
}

function AmountTarget({ period, metrics, dimension, team, open, returnTo }: TargetProps & { dimension: AmountKind }) {
  const text = useBilingualText()
  const { boardMoney, targets } = usePlanLabels()
  const { actual, goal, rate } = boardMeasure(metrics, dimension)
  const sales = dimension === 'performance'
  const metric = sales ? text('业绩', 'Sales') : text('商机', 'Opportunity')
  const label = targets[period.kind]
  const subject = text(`${team ? '全组' : ''}${label}${metric}金额`, `${team ? 'Group ' : ''}${label} · ${metric} amount`)
  const attainment = boardRateText(rate)
  const source = `${period.kind}-${dimension}-amount`
  const { count, goal: planned } = metrics.opportunities
  return <div className={classes.metric} data-dimension={dimension}>
    <Group gap="xs" className={classes.caption}>
      <span className={classes.symbol}><Icon path={sales ? mdiChartLine : mdiBullseyeArrow} size={0.8} aria-hidden /></span>
      {sales ? text('业绩', 'Sales') : text('商机金额', 'Opportunity amount')}
      {team && !sales && period.kind === 'week' && <Text span size="xs" c="dimmed">
        {text('商机数量', 'Count')} {count} / {planned}
      </Text>}
      <Icon className={classes.arrow} path={mdiArrowTopRight} size={0.8} aria-hidden />
    </Group>
    <TableTrigger className={classes.amount} aria-label={text(`查看${subject}明细`, `View details: ${subject}`)}
      aria-description={text(`已完成 ${boardMoney(actual)}，目标 ${boardMoney(goal)}，达成率 ${attainment}`,
        `Completed ${boardMoney(actual)}, target ${boardMoney(goal)}, attainment ${attainment}`)}
      data-autofocus={returnTo === source || undefined} onClick={(event) => open(period, dimension, event.currentTarget, source)}>
      <BoardAmount metrics={metrics} dimension={dimension} />
    </TableTrigger>
    <Group wrap="nowrap" gap="md">
      {rate !== null && <Progress.Root flex={1} size={6} bg="var(--app-list-pressed)">
        <Progress.Section color="var(--measure)" value={Math.min(100, rate)} withAria={false} role="progressbar"
          aria-valuenow={Math.min(100, rate)} aria-valuetext={attainment}
          aria-label={text(`${subject} · 达成率`, `${subject} · Attainment`)} />
      </Progress.Root>}
      <Text size="xs" c="dimmed">{text('达成率', 'Attainment')} <Text span size="sm" fw={650} c="var(--mantine-color-text)">{attainment}</Text></Text>
    </Group>
  </div>
}

export function BoardTargets(props: TargetProps) {
  const { period, metrics, team, open, returnTo } = props
  const text = useBilingualText()
  const weekly = period.kind === 'week'
  const tasks = execution(metrics)
  const title = text('任务执行率', 'Task execution')
  return <div className={classes.summary} data-weekly={weekly || undefined}>
    {amountColumns.map((dimension) => <AmountTarget {...props} key={dimension} dimension={dimension} />)}
    {weekly && <Group role="group" aria-label={title} className={classes.execution} gap="lg" justify="center">
      <BoardExecution ring tasks={tasks} label={team ? text('全组本周任务进度', 'Group task progress this week') : text('本周任务进度', 'Weekly task progress')} />
      <div>
        <Group gap={6} className={classes.caption}>{title}<Icon path={mdiArrowTopRight} size={0.75} aria-hidden /></Group>
        <TableTrigger className={classes.taskSummary} data-autofocus={returnTo === 'week-execution' || undefined}
          aria-label={team ? text('查看全组任务执行率明细', 'View group task details') : text('查看任务执行率明细', 'View task details')}
          onClick={(event) => open(period, 'execution', event.currentTarget, 'week-execution')}>
          {tasks.goal ? text(`已完成 ${tasks.count} / ${tasks.goal} 项`, `Completed ${tasks.count} of ${tasks.goal} tasks`)
            : text('本周无计划任务', 'No tasks planned this week')}
        </TableTrigger>
      </div>
    </Group>}
  </div>
}
