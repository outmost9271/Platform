import { Anchor, Group, Progress, Table, Text, Title, UnstyledButton } from '@mantine/core'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { usePlanLabels } from '../hooks/usePlanLabels'
import {
  boardMeasure, boardRateText, type AmountKind, type BoardPeriods, type BoardPerson, type DetailKind, type Metrics,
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
  const { boardMoney, targets } = usePlanLabels()
  const { actual, goal, rate } = boardMeasure(metrics, dimension)
  const goalText = boardMoney(goal)
  const pair = <span className={classes.pair}>
    <span>{boardMoney(actual, false)}</span><span className={classes.muted}> / {goalText}</span>
  </span>
  // Member rows already have one stretched trigger. Only individual and group totals drill down by cell.
  if (!open) return pair

  const source = `${period.kind}-${dimension}-amount`
  const metric = dimension === 'opportunities' ? text('商机', 'Opportunity') : text('业绩', 'Sales')
  const label = targets[period.kind]
  const subject = text(`${team ? '全组' : ''}${label}${metric}金额`, `${team ? 'Group ' : ''}${label} · ${metric} amount`)
  const actualText = boardMoney(actual)
  const attainment = boardRateText(rate)
  const description = text(`已完成 ${actualText}，目标 ${goalText}，达成率 ${attainment}`,
    `Completed ${actualText}, target ${goalText}, attainment ${attainment}`)
  const trigger = <UnstyledButton className={classes.amount} aria-haspopup="dialog" aria-label={text(`查看${subject}明细`, `View details: ${subject}`)}
    aria-description={description} data-autofocus={returnTo === source || undefined}
    onClick={(event) => open(period, dimension, event.currentTarget, source)}>
    {pair}
    {!team && <span className={classes.rate}>{attainment}</span>}
  </UnstyledButton>
  if (team) return trigger
  return <div className={classes.indicator}>
    {trigger}
    {rate !== null && <Progress.Root size={4} bg="var(--app-list-pressed)">
      <Progress.Section value={Math.min(100, rate)} color="var(--mantine-color-anchor)" withAria={false}
        role="progressbar" aria-valuenow={Math.min(100, rate)} aria-valuetext={attainment}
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
    <Group className={classes.heading}>
      <Title order={personal ? 2 : 3} fz="lg" fw={600}>{title}</Title>
    </Group>
    <div className={table.regular}>
      <BusinessTable variant="metrics" className={classes.matrix} layout="fixed" verticalSpacing="xs" horizontalSpacing="md" aria-label={title}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w="9.75rem">{text('周期', 'Period')}</Table.Th>
          {amountColumns.map((key) => <Table.Th scope="col" key={key}>{headings[key]}</Table.Th>)}
        </Table.Tr></Table.Thead>
        <Table.Tbody>{periodsInOrder.map((kind) => {
          const period = periods[kind]
          const { status, metrics, reviewedAt } = person[kind]
          const missing = status === 'missing'
          const shortcut = personal && kind !== 'week'
          return <Table.Tr key={kind} data-period={kind}>
            <Table.Td className={table.full}>
              <div className={classes.period}>
                <Group gap={4}>
                  <span title={`${targets[kind]} · ${periodLabel(period)}`}>{treeLabel(period)}</span>
                  {metrics && reviewedAt != null && <Text span size="xs" c="dimmed">{text('已复盘', 'Reviewed')}</Text>}
                </Group>
                {shortcut && !missing && <Group gap="sm">
                  <Anchor component={Link} size="sm" to={entryPath(period)} aria-label={action(kind, '制定', 'Edit')}>
                    {text('制定', 'Edit')}
                  </Anchor>
                  {metrics && <Anchor component={Link} size="sm" to={`${entryPath(period)}&review=1`} aria-label={action(kind, '完成', 'Review')}>
                    {text('完成', 'Review')}
                  </Anchor>}
                </Group>}
              </div>
            </Table.Td>
            {metrics ? amountColumns.map((dimension) => <Table.Td key={dimension} data-label={headings[dimension]}>
              <BoardAmount period={period} dimension={dimension} metrics={metrics} open={open} returnTo={returnTo} />
            </Table.Td>) : <Table.Td colSpan={2}>
              <Group gap="sm">
                <Text size="sm" c="dimmed">{missing ? text('未创建', 'Not created') : text('未制定', 'Not planned')}</Text>
                {shortcut && missing && period.start <= today && <Anchor component={Link} size="sm" to={entryPath(period, true)}>
                  {action(kind, '新建', 'New')}
                </Anchor>}
              </Group>
            </Table.Td>}
          </Table.Tr>
        })}</Table.Tbody>
      </BusinessTable>
    </div>
  </section>
}
