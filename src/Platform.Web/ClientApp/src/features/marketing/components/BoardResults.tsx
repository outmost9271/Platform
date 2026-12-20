import { ActionIcon, Group, Stack, Text, Title, Tooltip, VisuallyHidden } from '@mantine/core'
import { mdiInformationOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useId } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { TableTrigger } from '@Shared/ui/BusinessTable'
import { execution, type Counts } from '../model/board'
import { BoardExecution } from './BoardExecution'
import { BoardTargets, type BoardTargetsProps } from './BoardTargets'
import { dimensions, usePlanGroups, type Dimension } from './PlanGroup'
import classes from '../Board.module.css'

export type { RangeSelection } from './BoardTargets'
type Props = BoardTargetsProps & { canUseChannels: boolean }

function WeeklyWork({ person, periods, personal, canUseChannels, open, returnTo }: Props) {
  const text = useBilingualText()
  const groups = usePlanGroups()
  const id = useId()
  const title = personal ? text('我的本周工作', 'My work this week') : text('本周工作', 'Work this week')
  const executionLabel = text('本周任务进度', 'Weekly task progress')
  const week = person.week.metrics
  const metrics = week && !canUseChannels ? { ...week, channels: null } : week
  const tasks = metrics && execution(metrics)
  const note = metrics?.channels === null
    ? text('无渠道权限，仅统计项目推进和其他工作。', 'No channel access. Only project progress and other work count.')
    : text('仅统计项目推进、渠道工作和其他工作，不计商机数量。', 'Only project progress, channel work and other work count, not opportunities.')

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
    return dimension === 'tasks' ? text(`待完成 ${left} 项`, `${left} remaining`)
      : text(`待跟进 ${left} ${dimension === 'channels' ? '家' : '个'}`, `${left} to follow up`)
  }

  function workColumn(dimension: Dimension) {
    const label = dimension === 'opportunities' ? text('商机数量', 'Opportunity count') : groups[dimension].label
    const metric = metrics?.[dimension]
    return <Stack key={dimension} gap={4} className={classes.column}>
      <Group gap={6}>
        <Icon path={groups[dimension].icon} size={0.8} aria-hidden="true" />
        {metric ? trigger(dimension, label) : <Text fw={500}>{label}</Text>}
      </Group>
      {metric ? <Group id={`${id}-${dimension}`} justify="space-between" gap="xs" align="baseline">
        <span><VisuallyHidden>{text('已完成', 'Completed')}</VisuallyHidden><span className={classes.completed}>{metric.count}</span>
          <Text span c="dimmed"> / <VisuallyHidden>{text('目标', 'Target')}</VisuallyHidden>{metric.goal}</Text>
        </span>
        <Text c="dimmed">{remaining(dimension, metric)}</Text>
      </Group> : <Text size="sm" c="dimmed">{text('受限', 'Restricted')}</Text>}
    </Stack>
  }

  const completed = tasks && text(`已完成 ${tasks.count} / ${tasks.goal} 项`, `Completed ${tasks.count} of ${tasks.goal} tasks`)
  return <section aria-label={title}>
    <Group gap="xs" mb={tasks ? 'xs' : 0}>
      <Title order={personal ? 2 : 3} fz="var(--app-section-title-size)">{title}</Title>
      {tasks ? <>
        <Tooltip label={note} events={{ hover: true, focus: true, touch: true }}>
          <ActionIcon variant="transparent" c="dimmed" aria-label={text('任务统计说明', 'About task progress')} aria-description={note}>
            <Icon path={mdiInformationOutline} size={0.8} aria-hidden />
          </ActionIcon>
        </Tooltip>
        <Group className={classes.execution} ms="auto" gap="xs" role="group" aria-label={executionLabel}>
          <TableTrigger className={classes.taskSummary} aria-label={text('查看任务执行明细', 'View task details')}
            aria-describedby={`${id}-execution`} data-autofocus={returnTo === 'week-execution' || undefined}
            onClick={(event) => open(periods.week, 'execution', event.currentTarget, 'week-execution')}>
            <span id={`${id}-execution`}>{completed}</span>
          </TableTrigger>
          <BoardExecution tasks={tasks} label={executionLabel} />
        </Group>
      </> : <Text size="sm" c="dimmed">{person.week.status === 'missing'
        ? text('周计划未创建', 'No weekly plan') : text('周计划待填写', 'Weekly plan not filled in')}</Text>}
    </Group>
    {metrics && <div className={classes.columns}>{dimensions.map(workColumn)}</div>}
  </section>
}

export function BoardResults(props: Props) {
  return <Stack gap="lg" className={classes.board}>
    <BoardTargets {...props} />
    <WeeklyWork {...props} />
  </Stack>
}
