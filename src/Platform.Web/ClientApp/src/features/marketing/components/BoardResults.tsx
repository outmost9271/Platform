import { ActionIcon, Group, Stack, Text, Title, Tooltip, VisuallyHidden } from '@mantine/core'
import { mdiInformationOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useId } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { TableTrigger } from '@Shared/ui/BusinessTable'
import { execution, percent, rateText, type Counts } from '../model/board'
import { BoardExecution } from './BoardExecution'
import { BoardTargets, type BoardTargetsProps } from './BoardTargets'
import { dimensions, usePlanGroups, type Dimension } from './PlanGroup'
import classes from '../Board.module.css'

export type { RangeSelection } from './BoardTargets'

function WeeklyWork({ person, periods, personal, open, returnTo }: BoardTargetsProps) {
  const text = useBilingualText()
  const groups = usePlanGroups()
  const id = useId()
  const title = personal ? text('我的本周工作', 'My work this week') : text('本周工作', 'Work this week')
  const executionLabel = text('本周任务进度', 'Weekly task progress')
  const metrics = person.week.metrics
  const tasks = metrics && execution(metrics)
  const note = text('任务执行率只统计项目推进和关键人突破，不计商机数量和金额。',
    'Only project progress and key person breakthroughs count toward task execution, not opportunity counts or amounts.')

  function trigger(dimension: Dimension, label: string) {
    const source = `week-${dimension}`
    return <TableTrigger className={classes.drill} aria-label={text(`查看${label}明细`, `View details: ${label}`)}
      aria-describedby={`${id}-${dimension}`} data-autofocus={returnTo === source || undefined}
      onClick={(event) => open(periods.week, dimension, event.currentTarget, source)}>{label}</TableTrigger>
  }

  function remaining(dimension: Dimension, { count, goal }: Counts) {
    const left = goal - count
    if (!goal) return dimension === 'opportunities' ? text('目标为零', 'Zero target') : text('无计划项', 'None planned')
    if (dimension === 'opportunities') return left > 0 ? text(`还差 ${left} 个`, `${left} to go`)
      : left < 0 ? text(`超出 ${-left} 个`, `${-left} above target`) : text('已达标', 'Target met')
    if (left <= 0) return text('已完成', 'Done')
    return dimension === 'breakthroughs' ? text(`待突破 ${left} 项`, `${left} remaining`)
      : text(`待跟进 ${left} 个`, `${left} to follow up`)
  }

  function workColumn(dimension: Dimension, metric: Counts) {
    const label = dimension === 'opportunities' ? text('商机数量', 'Opportunity count') : groups[dimension].label
    return <Stack key={dimension} gap={4} className={classes.column}>
      <Group gap={6}>
        <Icon path={groups[dimension].icon} size={0.7} aria-hidden="true" />
        {trigger(dimension, label)}
      </Group>
      <Group id={`${id}-${dimension}`} justify="space-between" gap="xs" align="baseline">
        <span><VisuallyHidden>{text('已完成', 'Completed')}</VisuallyHidden><span className={classes.completed}>{metric.count}</span>
          <Text span size="sm" c="dimmed"> / <VisuallyHidden>{text('目标', 'Target')}</VisuallyHidden>{metric.goal}</Text>
        </span>
        {dimension === 'opportunities' && <Text size="sm" c="dimmed">
          {text('达成率', 'Attainment')} {rateText(percent(metric, 2))}
        </Text>}
        <Text size="sm">{remaining(dimension, metric)}</Text>
      </Group>
    </Stack>
  }

  const completed = tasks && text(`已完成 ${tasks.count} / ${tasks.goal} 项`, `Completed ${tasks.count} of ${tasks.goal} tasks`)
  return <section aria-label={title}>
    <Group gap="xs" mb={tasks ? 'xs' : 0}>
      <Title order={personal ? 2 : 3} fz="lg" fw={600}>{title}</Title>
      {tasks ? <>
        <Tooltip label={note} events={{ hover: true, focus: true, touch: true }}>
          <ActionIcon variant="transparent" c="dimmed" aria-label={text('任务统计说明', 'About task progress')} aria-description={note}>
            <Icon path={mdiInformationOutline} size={0.8} aria-hidden />
          </ActionIcon>
        </Tooltip>
        <Group className={classes.execution} ms="auto" gap="xs" role="group" aria-label={text('任务执行率', 'Task execution')}>
          <TableTrigger className={classes.taskSummary} aria-label={text('查看任务执行率明细', 'View task details')}
            aria-describedby={`${id}-execution`} data-autofocus={returnTo === 'week-execution' || undefined}
            onClick={(event) => open(periods.week, 'execution', event.currentTarget, 'week-execution')}>
            <span id={`${id}-execution`}>{completed}</span>
          </TableTrigger>
          <BoardExecution tasks={tasks} label={executionLabel} />
        </Group>
      </> : <Text size="sm" c="dimmed">{person.week.status === 'missing'
        ? text('周计划未创建', 'No weekly plan') : person.week.closedAt ? text('周计划未填报完结', 'Weekly plan closed unfilled') : text('周计划待填写', 'Weekly plan not filled in')}</Text>}
    </Group>
    {metrics && <div className={classes.columns}>{dimensions.map((key) => workColumn(key, metrics[key]))}</div>}
  </section>
}

export function BoardResults(props: BoardTargetsProps) {
  return <Stack gap="lg" className={classes.board}>
    <BoardTargets {...props} />
    <WeeklyWork {...props} />
  </Stack>
}
