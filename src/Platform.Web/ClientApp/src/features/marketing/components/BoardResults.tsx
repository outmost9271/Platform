import { Anchor, Button, Group, Progress, Stack, Text, Title, Tooltip, VisuallyHidden } from '@mantine/core'
import { mdiChevronDown, mdiChevronUp } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useId } from 'react'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { TableTrigger } from '@Shared/ui/BusinessTable'
import { usePlanLabels } from '../hooks/usePlanLabels'
import {
  amountOf, boardKinds, elapsedPercent, execution, percent,
  type BoardPeriods, type BoardPerson, type Counts, type DetailKind, type groupSummary,
} from '../model/board'
import type { Period, PlanKind } from '../model/plans'
import { entryPath } from '../public/planLinks'
import { dimensions, usePlanGroups, type Dimension } from './PlanGroup'
import classes from '../Board.module.css'

export type PeriodDisplay = { expanded: boolean; toggle: () => void }
type Team = Pick<ReturnType<typeof groupSummary>, 'size' | 'totals'> & {
  open: (period: Period, trigger: HTMLButtonElement) => void
}
type Props = {
  person: BoardPerson
  periods: BoardPeriods
  today: string
  personal?: PeriodDisplay & { team?: Team }
  canUseChannels: boolean
  open: (period: Period, dimension: DetailKind, trigger: HTMLButtonElement, source: string) => void
  returnTo?: string
}

const rateText = (rate: number | null) => rate === null ? '—' : `${rate}%`

function AmountRow({ label, subject, amount, elapsed, autoFocus, open }: {
  label?: string; subject: string; amount: Counts; elapsed: number; autoFocus?: boolean
  open: (trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const { money } = usePlanLabels()
  const rate = percent(amount, 2)
  const gap = (Math.round(amount.goal * 100) - Math.round(amount.count * 100)) / 100
  const balance = rate === null ? text('目标为零，不计算达成率', 'No rate for a zero target')
    : gap > 0 ? text(`距目标还差 ${money(gap)}`, `${money(gap)} to go`)
    : gap < 0 ? text(`已超额 ${money(-gap)}`, `${money(-gap)} above target`)
    : text('已达标', 'Target met')
  const time = text(`时间进度 ${elapsed}%`, `Time elapsed ${elapsed}%`)
  const completed = money(amount.count)
  const goal = money(amount.goal)
  const attainment = text('达成率', 'Attainment')
  return <div className={classes.result}>
    {label && <Text size="sm" fw={500}>{label}</Text>}
    <Group gap={6} align="baseline">
      <Tooltip label={`${balance} · ${time}`} openDelay={350} events={{ hover: true, focus: true, touch: false }}>
        <TableTrigger className={classes.amount} aria-label={text(`查看${subject}明细`, `View details: ${subject}`)}
          aria-description={text(`已完成 ${completed}，目标 ${goal}，${attainment} ${rateText(rate)}`,
            `Completed ${completed}, target ${goal}, ${attainment} ${rateText(rate)}`)}
          data-autofocus={autoFocus || undefined} onClick={(event) => open(event.currentTarget)}>{completed}</TableTrigger>
      </Tooltip>
      <Text size="sm" c="dimmed">/ {goal}</Text>
    </Group>
    <div className={classes.progress}>
      <Progress.Root size={6} className={classes.track}>
        {rate !== null && <Progress.Section value={Math.min(100, rate)} color="var(--mantine-color-anchor)"
          aria-label={`${subject} · ${attainment}`} aria-valuetext={rateText(rate)} />}
      </Progress.Root>
      <span aria-hidden="true" className={classes.marker} style={{ insetInlineStart: `${elapsed}%` }} />
    </div>
    <Text size="md" fw={600} ta="right">{rateText(rate)}</Text>
  </div>
}

function Targets({ person, periods, today, personal, open, returnTo }: Props) {
  const text = useBilingualText()
  const { targets, periodLabel, action } = usePlanLabels()
  const title = text('商机目标', 'Opportunity targets')
  const team = personal?.team
  const expanded = personal?.expanded ?? true
  const mine = text('我的', 'Mine')
  const group = text('团队', 'Team')

  function comparison(kind: PlanKind) {
    const period = periods[kind]
    const state = person[kind]
    const total = team?.totals[kind]
    const elapsed = elapsedPercent(period, today)
    const label = targets[kind]
    const source = `${kind}-amount`
    const create = state.status === 'missing'
    return <div key={kind} className={classes.comparison}>
      <Group gap="xs" px="md" pt="sm" pb={4} align="baseline">
        <Text fw={600}>{label}</Text>
        <Text size="xs" c="dimmed">{periodLabel(period)}</Text>
        {team && <Text size="xs" c="dimmed" ms="auto">
          {text(`${total?.filled ?? 0}/${team.size} 人已填报`, `${total?.filled ?? 0}/${team.size} submitted`)}
        </Text>}
      </Group>
      {state.metrics ? <AmountRow label={personal ? mine : undefined} elapsed={elapsed} amount={amountOf(state.metrics.opportunities)}
        subject={text(`${label}商机金额`, `${label} · Opportunity amount`)} autoFocus={returnTo === source}
        open={(trigger) => open(period, 'opportunities', trigger, source)} /> : <div className={classes.result}>
        {personal && <Text size="sm" fw={500}>{mine}</Text>}
        <Group gap="xs" className={classes.empty}>
          <Text size="sm" c="dimmed">{create ? text('未创建', 'Not created') : text('待填写', 'Pending')}</Text>
          {personal && kind !== 'week' && <Anchor component={Link} size="sm" to={entryPath(period, create)}>
            {create ? action(kind, '新建', 'New') : action(kind, '填写', 'Fill in')}
          </Anchor>}
        </Group>
      </div>}
      {team && (total ? <AmountRow label={group} elapsed={elapsed} amount={amountOf(total.opportunities)}
        subject={text(`全组${label}`, `Group ${label.toLowerCase()}`)} open={(trigger) => team.open(period, trigger)} />
        : <div className={classes.result}>
          <Text size="sm" fw={500}>{group}</Text>
          <Text className={classes.empty} size="sm" c="dimmed">{text('暂无填报', 'No submissions')}</Text>
        </div>)}
    </div>
  }

  return <section aria-label={title}>
    <Group gap="sm" mb="xs">
      <Title order={personal ? 2 : 3} fz="var(--app-section-title-size)">{title}</Title>
      <Text size="xs" c="dimmed">{text('已完成 / 目标 · 竖线表示时间进度', 'Completed / Target · Vertical marks show time elapsed')}</Text>
      {personal && <Button type="button" ms="auto" variant="subtle" size="compact-sm" aria-expanded={expanded} onClick={personal.toggle}
        rightSection={<Icon path={expanded ? mdiChevronUp : mdiChevronDown} size={0.8} aria-hidden="true" />}>
        {expanded ? text('收起季度和年度', 'Hide quarter and year') : text('展开季度和年度', 'Show quarter and year')}
      </Button>}
    </Group>
    <div className={classes.targets} data-member={!personal || undefined}>{boardKinds(expanded).map(comparison)}</div>
  </section>
}

function WeeklyWork({ person, periods, personal, canUseChannels, open, returnTo }: Props) {
  const text = useBilingualText()
  const groups = usePlanGroups()
  const id = useId()
  const title = personal ? text('我的本周工作', 'My work this week') : text('本周工作', 'Work this week')
  const executionLabel = text('任务执行率', 'Task execution')
  const week = person.week.metrics
  const metrics = week && !canUseChannels ? { ...week, channels: null } : week
  const tasks = metrics && execution(metrics)
  const restricted = metrics?.channels === null
  const note = restricted ? text('无渠道权限，任务执行率只统计项目推进和其他工作', 'No channel access. Only projects and other work count toward task execution.')
    : text('商机数量不计入任务执行率', 'Opportunity count is excluded from task execution.')

  function trigger(dimension: DetailKind, label: string) {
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
        {metric ? trigger(dimension, label) : <strong>{label}</strong>}
      </Group>
      {metric ? <Group id={`${id}-${dimension}`} justify="space-between" gap="xs" align="baseline">
        <span><VisuallyHidden>{text('已完成', 'Completed')}</VisuallyHidden><Text span fz="xl" fw={600}>{metric.count}</Text>
          <Text span c="dimmed"> / <VisuallyHidden>{text('目标', 'Target')}</VisuallyHidden>{metric.goal}</Text>
        </span>
        <Text size="sm" c="dimmed">{remaining(dimension, metric)}</Text>
      </Group> : <Text size="sm" c="dimmed">{text('受限', 'Restricted')}</Text>}
    </Stack>
  }

  return <section aria-label={title}>
    <Group gap="sm" mb={tasks ? 'xs' : 0}>
      <Title order={personal ? 2 : 3} fz="var(--app-section-title-size)">{title}</Title>
      {tasks && <Text size="xs" c="dimmed">{note}</Text>}
      {tasks ? <Group className={classes.execution} ms="auto" gap="xs" role="group" aria-label={executionLabel}>
        {trigger('execution', executionLabel)}
        <span id={`${id}-execution`}><Text span size="lg" fw={600}>{rateText(percent(tasks, 2))}</Text>
          <Text span size="sm" c="dimmed"> ({tasks.count} / {tasks.goal})</Text>
        </span>
      </Group> : <Text size="sm" c="dimmed">{person.week.status === 'missing'
        ? text('周计划未创建', 'No weekly plan') : text('周计划待填写', 'Weekly plan not filled in')}</Text>}
    </Group>
    {tasks && <div className={classes.columns}>{dimensions.map(workColumn)}</div>}
  </section>
}

export function BoardResults(props: Props) {
  return <Stack gap="lg" className={classes.board}>
    <Targets {...props} />
    <WeeklyWork {...props} />
  </Stack>
}
