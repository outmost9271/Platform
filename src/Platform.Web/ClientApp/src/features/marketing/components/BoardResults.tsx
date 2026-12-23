import { ActionIcon, Button, Group, Progress, Stack, Text, Title, Tooltip } from '@mantine/core'
import { mdiCalendarBlankOutline, mdiChevronRight, mdiInformationOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { percent, type BoardPerson, type DetailKind, type Metrics } from '../model/board'
import type { Period } from '../model/plans'
import { entryPath } from '../public/planLinks'
import { BoardStatus } from './BoardCompletion'
import { useBoardTaskNotes } from './BoardExecution'
import { BoardTargets } from './BoardTargets'
import { dimensions, usePlanGroups } from './PlanGroup'
import classes from '../Board.module.css'

type ResultsProps = {
  person: BoardPerson; period: Period; today: string; personal?: boolean; returnTo?: string; completion?: ReactNode
  open: (period: Period, dimension: DetailKind, trigger: HTMLButtonElement, source: string) => void
}

function WeeklyWork({ period, metrics, personal, open, returnTo }: ResultsProps & { metrics: Metrics }) {
  const text = useBilingualText()
  const groups = usePlanGroups()
  const title = text('本周工作', 'Work this week')
  const notes = useBoardTaskNotes()
  const note = [text('任务执行率只统计项目推进和关键人突破，不计商机数量和金额。',
    'Only project progress and key person breakthroughs count toward task execution, not opportunity counts or amounts.'),
    notes.projects, notes.breakthroughs].join(' ')
  return <section aria-label={title}>
    <Group gap={6} mb="sm">
      <Title order={personal ? 2 : 3} fz="lg" fw={600}>{title}</Title>
      <Tooltip label={note} multiline w={300} events={{ hover: true, focus: true, touch: true }}>
        <ActionIcon variant="transparent" c="dimmed" aria-label={text('任务统计说明', 'About task progress')} aria-description={note}>
          <Icon path={mdiInformationOutline} size={0.8} aria-hidden />
        </ActionIcon>
      </Tooltip>
      <Text size="sm" c="dimmed">{text('实际 / 计划 · 商机按新增项目统计', 'Actual / planned · Opportunities count new projects')}</Text>
    </Group>
    <div className={classes.workGrid}>{dimensions.map((dimension) => {
      const { label, icon } = groups[dimension]
      const metric = metrics[dimension]
      const source = `week-${dimension}`
      const rate = percent(metric, 2)
      return <div key={dimension} className={classes.workRow} data-dimension={dimension}>
        <Group gap="xs" wrap="nowrap">
          <span className={classes.symbol}><Icon path={icon} size={0.8} aria-hidden /></span>
          <TableTrigger aria-label={text(`查看${label}明细`, `View details: ${label}`)}
            aria-description={text(`已完成 ${metric.count}，目标 ${metric.goal}`, `Completed ${metric.count}, target ${metric.goal}`)}
            data-autofocus={returnTo === source || undefined}
            onClick={(event) => open(period, dimension, event.currentTarget, source)}>{label}</TableTrigger>
        </Group>
        <span className={classes.pair}>{metric.count}<span className={classes.muted}> / {metric.goal}</span></span>
        <Icon className={classes.arrow} path={mdiChevronRight} size={0.8} aria-hidden />
        {rate !== null && <Progress className={classes.workMeter} size={6} aria-hidden value={Math.min(100, rate)}
          color="var(--measure)" bg="var(--app-list-pressed)" radius="sm"
          style={{ '--step': metric.goal <= 24 ? `${100 / metric.goal}%` : undefined }} />}
      </div>
    })}</div>
  </section>
}

export function BoardResults(props: ResultsProps) {
  const { person, period, today, personal, open, returnTo } = props
  const text = useBilingualText()
  const { names, action } = usePlanLabels()
  const { kind } = period
  const { status, metrics } = person[kind]
  const title = personal ? text('我的目标', 'My targets') : text('目标概览', 'Target overview')
  const missing = status === 'missing'
  const path = entryPath(period)
  return <Stack gap="lg" className={classes.board}>
    <section aria-label={title} data-period={kind}>
      <Group gap="sm" mb="sm" mih={32}>
        <Title order={personal ? 2 : 3} fz="lg" fw={600}>{title}</Title>
        {metrics && <BoardStatus plan={person[kind]} period={period} today={today} />}
        {personal && metrics && <Group gap="xs" ms="auto">
          <Button component={Link} variant="subtle" size="compact-sm" to={path}>{text('计划制定', 'Edit plan')}</Button>
          <Button component={Link} variant="light" size="compact-sm" to={`${path}&review=1`}>{text('计划完成', 'Plan review')}</Button>
        </Group>}
      </Group>
      {metrics ? <BoardTargets period={period} metrics={metrics} open={open} returnTo={returnTo} />
        : <Empty appearance="panel" className={classes.emptyTargets} mdiPath={mdiCalendarBlankOutline}
          title={missing ? text(`${names[kind]}未创建`, 'Plan not created') : text(`${names[kind]}未制定`, 'Plan not set')}
          action={personal && period.start <= today && <Button component={Link} variant="light" to={entryPath(period, missing)}
            leftSection={missing && <Icon path={mdiPlus} size={0.85} aria-hidden />}>
            {missing ? action(kind, '新建', 'New') : text('计划制定', 'Edit plan')}
          </Button>} />}
    </section>
    {metrics && props.completion}
    {kind === 'week' && metrics && <WeeklyWork {...props} metrics={metrics} />}
  </Stack>
}
