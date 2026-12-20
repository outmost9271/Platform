import { Anchor, Group, Progress, SegmentedControl, Table, Text, Title, Tooltip, VisuallyHidden } from '@mantine/core'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { usePlanLabels } from '../hooks/usePlanLabels'
import {
  amountOf, elapsedPercent, percent, targetPeriods, type AmountKind, type BoardPeriods, type BoardPerson,
  type Counts, type DetailKind, type Metrics, type TargetRange, type groupSummary,
} from '../model/board'
import type { Period, PlanKind } from '../model/plans'
import { entryPath } from '../public/planLinks'
import classes from '../Board.module.css'

export type RangeSelection = { range: TargetRange; changeRange: (range: TargetRange) => void }
type Team = Pick<ReturnType<typeof groupSummary>, 'size' | 'totals'> & {
  open: (period: Period, dimension: AmountKind, trigger: HTMLButtonElement) => void
}
export type BoardTargetsProps = {
  person: BoardPerson
  periods: BoardPeriods
  today: string
  display: RangeSelection
  personal?: { team?: Team }
  open: (period: Period, dimension: DetailKind, trigger: HTMLButtonElement, source: string) => void
  returnTo?: string
}

function AmountRow({ owner, label, subject, amount, elapsed, autoFocus, open }: {
  owner?: string; label: string; subject: string; amount: Counts; elapsed: number; autoFocus?: boolean
  open: (trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const { money } = usePlanLabels()
  const rate = percent(amount, 2)
  const rateText = rate === null ? '—' : `${rate}%`
  const gap = (Math.round(amount.goal * 100) - Math.round(amount.count * 100)) / 100
  const balance = rate === null ? text('目标为零，不计算达成率', 'No rate for a zero target')
    : gap > 0 ? text(`距目标还差 ${money(gap)}`, `${money(gap)} to go`)
    : gap < 0 ? text(`已超额 ${money(-gap)}`, `${money(-gap)} above target`)
    : text('已达标', 'Target met')
  const time = text(`时间进度 ${elapsed}%`, `Time elapsed ${elapsed}%`)
  const completed = money(amount.count)
  const goal = money(amount.goal)
  return <Table.Tr h="2.625rem">
    {owner && <Table.Th scope="rowgroup" rowSpan={2} fw={500}>{owner}</Table.Th>}
    <Table.Th scope="row" fw={400}>{label}</Table.Th>
    <Table.Td ta="right">{goal}</Table.Td>
    <Table.Td ta="right">
      <Tooltip label={`${balance} · ${time}`} openDelay={350} events={{ hover: true, focus: true, touch: false }}>
        <TableTrigger className={classes.completed} aria-label={text(`查看${subject}明细`, `View details: ${subject}`)}
          aria-description={text(`已完成 ${completed}，目标 ${goal}，达成率 ${rateText}`,
            `Completed ${completed}, target ${goal}, attainment ${rateText}`)}
          data-autofocus={autoFocus || undefined} onClick={(event) => open(event.currentTarget)}>{completed}</TableTrigger>
      </Tooltip>
    </Table.Td>
    <Table.Td>
      <div className={classes.attainment}>
        <div className={classes.progress}>
          <Progress.Root size={6} bg="var(--app-list-pressed)">
            {rate !== null && <Progress.Section value={Math.min(100, rate)} color="var(--mantine-color-anchor)"
              withAria={false} role="progressbar" aria-valuenow={Math.min(100, rate)} aria-valuetext={rateText}
              aria-label={`${subject} · ${text('达成率', 'Attainment')}`} />}
          </Progress.Root>
          <span aria-hidden="true" className={classes.marker} style={{ insetInlineStart: `${elapsed}%` }} />
        </div>
        <Text fw={500} ta="right" aria-hidden={rate !== null}>{rateText}</Text>
      </div>
    </Table.Td>
  </Table.Tr>
}

export function BoardTargets({ person, periods, today, display, personal, open, returnTo }: BoardTargetsProps) {
  const text = useBilingualText()
  const { targets, periodLabel, action } = usePlanLabels()
  const title = text('目标概览', 'Target overview')
  const team = personal?.team
  const labels = { opportunities: text('商机', 'Opportunity'), performance: text('业绩', 'Sales') }

  function comparison(kind: PlanKind) {
    const period = periods[kind]
    const state = person[kind]
    const total = team?.totals[kind]
    const elapsed = elapsedPercent(period, today)
    const label = targets[kind]
    const create = state.status === 'missing'

    function rows(metrics: Metrics | null, group?: Team) {
      const owner = group ? text('团队', 'Team') : personal ? text('我的', 'Mine') : undefined
      if (!metrics) return <Table.Tbody><Table.Tr h="5.25rem">
        {owner && <Table.Th scope="row" fw={500}>{owner}</Table.Th>}
        <Table.Td colSpan={4}>
          <Group gap="xs">
            <Text size="sm" c="dimmed">{group ? text('暂无填报', 'No submissions')
              : create ? text('未创建', 'Not created') : text('待填写', 'Pending')}</Text>
            {!group && personal && kind !== 'week' && <Anchor component={Link} size="sm" to={entryPath(period, create)}>
              {create ? action(kind, '新建', 'New') : action(kind, '填写', 'Fill in')}
            </Anchor>}
          </Group>
        </Table.Td>
      </Table.Tr></Table.Tbody>
      return <Table.Tbody>{(['opportunities', 'performance'] as const).map((dimension) => {
        const source = `${kind}-${dimension}-amount`
        const metric = labels[dimension]
        const subject = text(`${group ? '全组' : ''}${label}${metric}金额`, `${group ? 'Group ' : ''}${label} · ${metric} amount`)
        return <AmountRow key={dimension} owner={dimension === 'opportunities' ? owner : undefined} label={metric}
          subject={subject} elapsed={elapsed} amount={amountOf(metrics[dimension])} autoFocus={returnTo === source}
          open={(trigger) => group ? group.open(period, dimension, trigger) : open(period, dimension, trigger, source)} />
      })}</Table.Tbody>
    }

    return <div key={kind} className={classes.comparison}>
      <Group gap="xs" px={6} pt="sm" pb={4} align="baseline">
        <Text fw={600}>{label}</Text>
        <Text size="sm" c="dimmed">{periodLabel(period)}</Text>
        {team && <Text size="sm" c="dimmed" ms="auto">
          {text(`${total?.filled ?? 0}/${team.size} 人已填报`, `${total?.filled ?? 0}/${team.size} submitted`)}
        </Text>}
      </Group>
      <BusinessTable variant="metrics" aria-label={label} layout="fixed" fz="md" horizontalSpacing={6} verticalSpacing={4}>
        <Table.Thead><Table.Tr>
          {personal && <Table.Th scope="col" w="9%"><VisuallyHidden>{text('范围', 'Scope')}</VisuallyHidden></Table.Th>}
          <Table.Th scope="col" w={personal ? text('9%', '16%') : '17%'}>{text('指标', 'Metric')}</Table.Th>
          <Table.Th scope="col" ta="right" w="20%">{text('目标金额', 'Target')}</Table.Th>
          <Table.Th scope="col" ta="right" w="29%">{text('完成金额', 'Actual')}</Table.Th>
          <Table.Th scope="col" ta="right">{text('达成进度', 'Attainment')}</Table.Th>
        </Table.Tr></Table.Thead>
        {rows(state.metrics)}
        {team && rows(total ?? null, team)}
      </BusinessTable>
    </div>
  }

  return <section aria-label={title}>
    <Group gap="sm" mb="xs">
      <Title order={personal ? 2 : 3} fz="var(--app-section-title-size)">{title}</Title>
      <Text size="sm" c="dimmed">{text('竖线表示时间进度 · 业绩按赢单项目的最终审批含税报价统计',
        'Vertical marks show time elapsed · Sales use the final approved, tax-inclusive quote on won projects')}</Text>
      <SegmentedControl<TargetRange> ms="auto" aria-label={text('目标周期', 'Target periods')}
        value={display.range} onChange={display.changeRange} data={[
          { value: 'weekMonth', label: text('周度与月度', 'Week & month') },
          { value: 'quarterYear', label: text('季度与年度', 'Quarter & year') },
        ]} />
    </Group>
    <div className={classes.targets}>{targetPeriods[display.range].map(comparison)}</div>
  </section>
}
