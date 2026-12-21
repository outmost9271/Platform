import { ActionIcon, Button, Group, Progress, Title, Tooltip } from '@mantine/core'
import { mdiArrowRight, mdiCalendarWeekOutline, mdiInformationOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { execution, percent, type Counts } from '../model/board'
import { entryPath } from '../public/planLinks'
import { BoardExecution } from './BoardExecution'
import { BoardTargets, type BoardTargetsProps } from './BoardTargets'
import { usePlanGroups, type Dimension } from './PlanGroup'
import classes from '../Board.module.css'

function WeeklyPlanLink({ person, periods, today }: BoardTargetsProps) {
  const text = useBilingualText()
  const { status, closedAt, metrics } = person.week
  const missing = status === 'missing'
  const review = !missing && (!!closedAt || today > periods.week.end)
  function label() {
    if (missing) return text('新建周计划', 'New weekly plan')
    if (closedAt) return metrics ? text('查看已完结周计划', 'View closed weekly plan')
      : text('周计划已完结 · 未填报', 'Weekly plan closed · Not submitted')
    if (review) return text('完结周计划', 'Close weekly plan')
    return status === 'pending' ? text('填写周计划', 'Fill weekly plan') : text('查看周计划', 'View weekly plan')
  }
  return <Button component={Link} size={metrics ? 'compact-sm' : 'sm'} variant={metrics ? 'subtle' : 'light'}
    to={entryPath(periods.week, missing) + (review ? '&review=1' : '')}
    leftSection={missing && <Icon path={mdiPlus} size={0.8} aria-hidden />}
    rightSection={!missing && <Icon path={mdiArrowRight} size={0.8} aria-hidden />}>
    {label()}
  </Button>
}

function WeeklyWork(props: BoardTargetsProps) {
  const { person, periods, personal, open, returnTo } = props
  const text = useBilingualText()
  const groups = usePlanGroups()
  const title = text('本周工作', 'Work this week')
  const taskLabel = text('任务执行率', 'Task execution')
  const metrics = person.week.metrics
  const tasks = metrics && execution(metrics)
  const action = personal && <WeeklyPlanLink {...props} />
  const note = text('任务执行率只统计项目推进和关键人突破，不计商机数量和金额。',
    'Only project progress and key person breakthroughs count toward task execution, not opportunity counts or amounts.')

  function workRow(dimension: Dimension, metric: Counts) {
    const label = dimension === 'opportunities' ? text('商机数量', 'Opportunity count') : groups[dimension].label
    const source = `week-${dimension}`
    const rate = percent(metric, 2)
    return <div className={classes.workRow}>
      <Group gap="xs" wrap="nowrap">
        <Icon path={groups[dimension].icon} size={0.8} aria-hidden />
        <TableTrigger aria-label={text(`查看${label}明细`, `View details: ${label}`)}
          aria-description={text(`已完成 ${metric.count}，目标 ${metric.goal}`, `Completed ${metric.count}, target ${metric.goal}`)}
          data-autofocus={returnTo === source || undefined}
          onClick={(event) => open(periods.week, dimension, event.currentTarget, source)}>{label}</TableTrigger>
      </Group>
      {rate !== null ? <Progress size={4} aria-hidden value={Math.min(100, rate)} className={classes.executionTrack}
        color="var(--mantine-color-anchor)" bg="var(--app-list-pressed)" /> : <span />}
      <span className={classes.pair}>{metric.count}<span className={classes.muted}> / {metric.goal}</span></span>
    </div>
  }

  return <section aria-label={title} className={classes.work}>
    <Group className={classes.heading} gap={6}>
      <Title order={personal ? 2 : 3} fz="lg" fw={600}>{title}</Title>
      {tasks && <Tooltip label={note} multiline w={300} events={{ hover: true, focus: true, touch: true }}>
        <ActionIcon variant="transparent" c="dimmed" aria-label={text('任务统计说明', 'About task progress')} aria-description={note}>
          <Icon path={mdiInformationOutline} size={0.8} aria-hidden />
        </ActionIcon>
      </Tooltip>}
      {tasks && action && <Group ms="auto">{action}</Group>}
    </Group>
    {metrics && tasks ? <>
      <Group className={classes.execution} gap="lg" role="group" aria-label={taskLabel}>
        <BoardExecution ring tasks={tasks} label={text('本周任务进度', 'Weekly task progress')} />
        <TableTrigger className={classes.taskSummary} aria-label={text('查看任务执行率明细', 'View task details')}
          aria-description={text(`已完成 ${tasks.count} / ${tasks.goal} 项`, `Completed ${tasks.count} of ${tasks.goal} tasks`)}
          data-autofocus={returnTo === 'week-execution' || undefined}
          onClick={(event) => open(periods.week, 'execution', event.currentTarget, 'week-execution')}>
          {tasks.goal ? text(`已完成 ${tasks.count} / ${tasks.goal} 项`, `Completed ${tasks.count} of ${tasks.goal} tasks`)
            : text('本周无计划任务', 'No tasks planned this week')}
        </TableTrigger>
      </Group>
      {workRow('projects', metrics.projects)}
      {workRow('breakthroughs', metrics.breakthroughs)}
      {workRow('opportunities', metrics.opportunities)}
    </> : <Empty appearance="panel" className={classes.emptyWork} mdiPath={mdiCalendarWeekOutline} action={action}
      title={person.week.status === 'missing' ? text('周计划未创建', 'No weekly plan') : person.week.closedAt
        ? text('周计划未填报完结', 'Weekly plan closed unfilled') : text('周计划待填写', 'Weekly plan not filled in')} />}
  </section>
}

export function BoardResults(props: BoardTargetsProps) {
  return <div className={classes.board}>
    <div className={classes.personal}>
      <BoardTargets {...props} />
      <WeeklyWork {...props} />
    </div>
  </div>
}
