import { Anchor, Group, Progress, Stack, Text, Title, VisuallyHidden } from '@mantine/core'
import { useId } from 'react'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { TableTrigger } from '@Shared/ui/BusinessTable'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { amountOf, elapsedPercent, execution, percent, type BoardPeriods, type BoardPerson, type DetailKind } from '../model/board'
import { planKinds, type Period, type PlanKind } from '../model/plans'
import { entryPath } from '../public/planLinks'
import { dimensions, type Dimension } from './PlanGroup'
import classes from '../Board.module.css'

type Props = {
  person: BoardPerson
  periods: BoardPeriods
  today: string
  personal: boolean
  canUseChannels: boolean
  open: (period: Period, dimension: DetailKind, trigger: HTMLButtonElement, source: string) => void
  returnTo?: string
}

const rateText = (rate: number | null) => rate === null ? '—' : `${rate}%`

function ProgressLine({ label, rate, elapsed }: { label: string; rate: number | null; elapsed?: number }) {
  // A zero target has no attainment rate. Only the calendar marker remains on the track.
  if (rate === null && elapsed === undefined) return null
  return <div className={classes.progress}>
    <Progress.Root size={6} className={classes.track}>
      {rate !== null && <Progress.Section value={Math.min(100, rate)} color="var(--mantine-color-anchor)"
        aria-label={label} aria-valuetext={rateText(rate)} />}
    </Progress.Root>
    {elapsed !== undefined && <span aria-hidden="true" className={classes.marker} style={{ insetInlineStart: `${elapsed}%` }} />}
  </div>
}

export function BoardResults({ person, periods, today, personal, canUseChannels, open, returnTo }: Props) {
  const text = useBilingualText()
  const { action, targets, money, periodLabel } = usePlanLabels()
  const id = useId()
  const targetsTitle = personal ? text('我的商机目标', 'My opportunity targets') : text('商机目标', 'Opportunity targets')
  const workTitle = personal ? text('我的本周工作', 'My work this week') : text('本周工作', 'Work this week')
  const missing = text('未创建', 'Not created')
  const pending = text('待填写', 'Not filled in')
  const completed = text('已完成', 'Completed')
  const target = text('目标', 'Target')
  const attainment = text('达成率', 'Attainment')
  const executionLabel = text('任务执行率', 'Task execution')
  const labels = {
    opportunities: text('商机数量', 'Opportunity count'), projects: text('项目推进', 'Project progress'),
    channels: text('渠道跟进', 'Channel follow-ups'), tasks: text('其他工作', 'Other work'),
  }
  const week = person.week.metrics
  const metrics = week && !canUseChannels ? { ...week, channels: null } : week
  const tasks = metrics && execution(metrics)
  const restricted = !canUseChannels || metrics?.channels === null
  const executionNote = restricted
    ? text('无渠道权限，任务执行率只统计项目推进和其他工作', 'No channel access. Only projects and other work count toward task execution.')
    : text('商机数量不计入任务执行率', 'Opportunity count is excluded from task execution.')

  // Weekly amount and count share a detail query, but must restore focus to different buttons.
  function trigger(period: Period, dimension: DetailKind, source: string, label: string, subject = label) {
    return <TableTrigger className={classes.drill} aria-label={text(`查看${subject}明细`, `View details: ${subject}`)}
      aria-describedby={`${id}-${source}`} data-autofocus={returnTo === source || undefined}
      onClick={(event) => open(period, dimension, event.currentTarget, source)}>{label}</TableTrigger>
  }

  function amountColumn(kind: PlanKind) {
    const period = periods[kind]
    const state = person[kind]
    const label = targets[kind]
    const subject = text(`${label}商机金额`, `${label} · Opportunity amount`)
    const source = `${kind}-amount`
    const header = <Group gap={6} justify="space-between" align="baseline">
      {state.metrics ? trigger(period, 'opportunities', source, label, subject) : <strong>{label}</strong>}
      <Text size="xs" c="dimmed">{periodLabel(period)}</Text>
    </Group>
    if (!state.metrics) {
      const create = state.status === 'missing'
      return <Stack key={kind} gap="xs" className={classes.column}>
        {header}
        <Text size="sm" c="dimmed">{create ? missing : pending}</Text>
        {personal && kind !== 'week' && <Anchor component={Link} size="sm" w="fit-content" to={entryPath('/marketing', period, create)}>
          {create ? action(kind, '新建', 'New') : action(kind, '填写', 'Fill in')}
        </Anchor>}
      </Stack>
    }
    const amount = amountOf(state.metrics.opportunities)
    const rate = percent(amount, 2)
    const elapsed = elapsedPercent(period, today)
    const gap = (Math.round(amount.goal * 100) - Math.round(amount.count * 100)) / 100
    const balance = rate === null ? text('目标为零，不计算达成率', 'No rate for a zero target')
      : gap > 0 ? text(`距目标还差 ${money(gap)}`, `${money(gap)} to go`)
      : gap < 0 ? text(`已超额 ${money(-gap)}`, `${money(-gap)} above target`)
      : text('已达标', 'Target met')
    return <Stack key={kind} gap={6} className={classes.column}>
      {header}
      <Stack id={`${id}-${source}`} gap={6} flex={1}>
        <Group gap={4} align="baseline">
          <Text size="sm" c="dimmed">{completed}</Text>
          <strong className={classes.amount}>{money(amount.count)}</strong>
        </Group>
        <Group gap={4} align="baseline">
          <Text size="sm" c="dimmed">{text('目标金额', 'Target')}</Text>
          <Text size="sm" ms="auto">{money(amount.goal)}</Text>
        </Group>
        <Group justify="space-between" gap={4} align="baseline" mt="auto">
          <Text size="sm">{attainment} <strong>{rateText(rate)}</strong></Text>
          <Text size="xs" c="dimmed">{text('时间进度', 'Time elapsed')} {Number(elapsed.toFixed(1))}%</Text>
        </Group>
        <ProgressLine label={`${subject} · ${attainment}`} rate={rate} elapsed={elapsed} />
        <Text size="sm" c="dimmed" mt={2}>{balance}</Text>
      </Stack>
    </Stack>
  }

  function workColumn(dimension: Dimension) {
    const label = labels[dimension]
    const source = `week-${dimension}`
    const metric = metrics?.[dimension]
    if (!metric) return <Stack key={dimension} gap="xs" className={classes.column}>
      <strong>{label}</strong>
      <Text size="sm" c="dimmed">{dimension === 'channels' && restricted ? text('受限', 'Restricted') : '—'}</Text>
    </Stack>
    const rate = percent(metric, 2)
    return <Stack key={dimension} gap={6} className={classes.column}>
      {trigger(periods.week, dimension, source, label)}
      <Stack gap={6} id={`${id}-${source}`}>
        <Group justify="space-between" gap={4} align="baseline">
          <span><VisuallyHidden>{completed}</VisuallyHidden><Text span fz="xl" fw={600}>{metric.count}</Text>
            <Text span c="dimmed"> / <VisuallyHidden>{target}</VisuallyHidden>{metric.goal}</Text>
          </span>
          <Text size="sm" fw={600}>{rateText(rate)}</Text>
        </Group>
        <ProgressLine label={`${label} · ${attainment}`} rate={rate} />
      </Stack>
    </Stack>
  }

  return <Stack gap="lg" className={classes.board}>
    <section aria-label={targetsTitle}>
      <Group justify="space-between" gap="xs" mb="xs">
        <Title order={personal ? 2 : 3} fz="var(--app-section-title-size)">{targetsTitle}</Title>
        {planKinds.some((kind) => person[kind].metrics) && <Text size="xs" c="dimmed">
          {text(`竖线表示时间进度，按北京时间逐日计算（截至 ${today}）`,
            `Vertical lines show calendar days elapsed through ${today} (Beijing time).`)}
        </Text>}
      </Group>
      <div className={classes.columns}>{planKinds.map(amountColumn)}</div>
    </section>
    <section aria-label={workTitle}>
      <Group gap="sm" mb="xs">
        <Title order={personal ? 2 : 3} fz="var(--app-section-title-size)">{workTitle}</Title>
        {tasks && <Text size="xs" c="dimmed">{completed} / {target} · {executionNote}</Text>}
        {tasks ? <Group className={classes.execution} ms="auto" gap="xs" role="group" aria-label={executionLabel}>
          {trigger(periods.week, 'execution', 'week-execution', executionLabel)}
          <span id={`${id}-week-execution`}><Text span size="lg" fw={600}>{rateText(percent(tasks, 2))}</Text>
            <Text span size="sm" c="dimmed"> ({tasks.count} / {tasks.goal})</Text>
          </span>
        </Group> : <Text size="sm" c="dimmed" ms="auto">{person.week.status === 'missing'
          ? text('周计划未创建', 'No weekly plan') : text('周计划待填写', 'Weekly plan not filled in')}</Text>}
      </Group>
      <div className={classes.columns}>{dimensions.map(workColumn)}</div>
    </section>
  </Stack>
}
