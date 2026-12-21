import { Anchor, Group, Progress, Table, Text, Title, Tooltip, UnstyledButton } from '@mantine/core'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { usePlanLabels } from '../hooks/usePlanLabels'
import {
  boardMeasure, rateText, type AmountKind, type BoardPeriods, type BoardPerson, type DetailKind, type Metrics,
} from '../model/board'
import type { Period } from '../model/plans'
import { entryPath } from '../public/planLinks'
import classes from '../Board.module.css'

export type BoardTargetsProps = {
  person: BoardPerson
  periods: BoardPeriods
  today: string
  personal?: boolean
  open: (period: Period, dimension: DetailKind, trigger: HTMLButtonElement, source: string) => void
  returnTo?: string
}

const periodsInOrder = ['week', 'month', 'quarter', 'year'] as const
export const amountColumns = ['performance', 'opportunities'] as const

export function BoardAmount({ period, dimension, metrics, team, open, returnTo }: {
  period: Period; dimension: AmountKind; metrics: Metrics; team?: boolean; returnTo?: string
  open?: (period: Period, dimension: AmountKind, trigger: HTMLButtonElement, source: string) => void
}) {
  const text = useBilingualText()
  const { boardAmounts, targets, current } = usePlanLabels()
  const measure = boardMeasure(metrics, period.kind, dimension)
  const { actual, goal, unit } = boardAmounts(measure.actual, measure.goal)
  const { rate } = measure
  const pair = <span className={classes.pair}>
    <span>{actual}{goal === null && unit}</span><span className={classes.muted}> / {goal === null ? '—' : goal + unit}</span>
  </span>
  // Member rows already have one stretched trigger. Only individual and group totals drill down by cell.
  if (!open) return pair

  const source = `${period.kind}-${dimension}-amount`
  const metric = dimension === 'opportunities' ? text('商机', 'Opportunity') : text('业绩', 'Sales')
  const label = goal === null ? current.week : targets[period.kind]
  const subject = text(`${team ? '全组' : ''}${label}${metric}金额`, `${team ? 'Group ' : ''}${label} · ${metric} amount`)
  const note = text('周商机只设数量目标', 'Weekly opportunities have a count target only')
  const description = goal === null ? text(`已完成 ${actual}${unit}，${note}`, `Completed ${actual}${unit}. ${note}`)
    : text(`已完成 ${actual}${unit}，目标 ${goal}${unit}，达成率 ${rateText(rate)}`,
      `Completed ${actual}${unit}, target ${goal}${unit}, attainment ${rateText(rate)}`)
  const trigger = <UnstyledButton className={classes.amount} aria-haspopup="dialog" aria-label={text(`查看${subject}明细`, `View details: ${subject}`)}
    aria-description={description} data-autofocus={returnTo === source || undefined}
    onClick={(event) => open(period, dimension, event.currentTarget, source)}>
    {pair}
    {!team && goal !== null && <span className={classes.rate}>{rateText(rate)}</span>}
  </UnstyledButton>
  if (goal === null) return <Tooltip label={note} events={{ hover: true, focus: true, touch: true }}>{trigger}</Tooltip>
  if (team) return trigger
  return <div className={classes.indicator}>
    {trigger}
    {rate !== null && <Progress.Root size={4} bg="var(--app-list-pressed)">
      <Progress.Section value={Math.min(100, rate)} color="var(--mantine-color-anchor)" withAria={false}
        role="progressbar" aria-valuenow={Math.min(100, rate)} aria-valuetext={rateText(rate)}
        aria-label={text(`${subject} · 达成率`, `${subject} · Attainment`)} />
    </Progress.Root>}
  </div>
}

export function BoardTargets({ person, periods, today, personal, open, returnTo }: BoardTargetsProps) {
  const text = useBilingualText()
  const { targets, action, periodLabel, treeLabel } = usePlanLabels()
  const title = personal ? text('我的目标', 'My targets') : text('目标概览', 'Target overview')
  const headings = { performance: text('业绩', 'Sales'), opportunities: text('商机金额', 'Opportunities') }
  return <section aria-label={title} className={classes.targets}>
    <Group justify="space-between" className={classes.heading}>
      <Title order={personal ? 2 : 3} fz="lg" fw={600}>{title}</Title>
      <Text size="sm" c="dimmed">{text('完成 / 目标', 'Actual / target')}</Text>
    </Group>
    <div className={table.regular}>
      <BusinessTable variant="metrics" className={classes.matrix} layout="fixed" verticalSpacing="xs" horizontalSpacing="md" aria-label={title}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w="8.5rem">{text('周期', 'Period')}</Table.Th>
          {amountColumns.map((key) => <Table.Th scope="col" key={key}>{headings[key]}</Table.Th>)}
        </Table.Tr></Table.Thead>
        <Table.Tbody>{periodsInOrder.map((kind) => {
          const period = periods[kind]
          const { status, metrics, closedAt } = person[kind]
          const create = status === 'missing'
          const review = !create && (closedAt || period.end < today)
          return <Table.Tr key={kind} data-period={kind}>
            <Table.Td className={table.full}>
              <div className={classes.period}>
                <span title={`${targets[kind]} · ${periodLabel(period)}`}>{treeLabel(period)}</span>
                {closedAt && <span className={classes.muted}>{text('已完结', 'Closed')}</span>}
                {personal && kind !== 'week' && review && <Anchor component={Link} size="sm" to={`${entryPath(period)}&review=1`}>
                  {closedAt ? text('查看完结记录', 'View archive') : text('完结计划', 'Review and close')}
                </Anchor>}
              </div>
            </Table.Td>
            {metrics ? amountColumns.map((dimension) => <Table.Td key={dimension} data-label={headings[dimension]}>
              <BoardAmount period={period} dimension={dimension} metrics={metrics} open={open} returnTo={returnTo} />
            </Table.Td>) : <Table.Td colSpan={2}>
              <Group gap="sm">
                <Text size="sm" c="dimmed">{create ? text('未创建', 'Not created') : closedAt ? text('未填报完结', 'Closed unfilled') : text('待填写', 'Pending')}</Text>
                {personal && kind !== 'week' && !review && <Anchor component={Link} size="sm" to={entryPath(period, create)}>
                  {create ? action(kind, '新建', 'New') : action(kind, '填写', 'Fill in')}
                </Anchor>}
              </Group>
            </Table.Td>}
          </Table.Tr>
        })}</Table.Tbody>
      </BusinessTable>
    </div>
  </section>
}
