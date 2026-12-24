import { Badge, Button, Group, Progress, Stack, Table, Text, Title } from '@mantine/core'
import { mdiBullseyeArrow, mdiCalendarMonthOutline, mdiCashPlus, mdiChartLine, mdiCheck } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { MouseEventHandler, Ref } from 'react'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { MetricLabel } from '@Shared/ui/MetricDisplay'
import responsive from '@Shared/styles/ResponsiveTable.module.css'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { percent, rateText } from '../model/board'
import { monthlyShare, needsInput, planKinds, type PlanKind } from '../model/plans'
import { deadline, planStatus } from '../model/planStatus'
import type { PlanNode } from '../model/planTree'
import { entryPath } from '../public/planLinks'
import classes from '../PlanCalendar.module.css'

type LedgerProps = {
  today: string
  link: (key: string, review?: boolean) => { state: { listKey: string }; onClick: MouseEventHandler; ref?: Ref<HTMLAnchorElement> }
}

function PlanActions({ node, link, compact }: Pick<LedgerProps, 'link'> & { node: PlanNode; compact?: boolean }) {
  const text = useBilingualText()
  const { periodLabel } = usePlanLabels()
  const { key, entry } = node
  const path = entryPath(entry)
  const description = periodLabel(entry)
  const size = compact ? 'compact-sm' : 'sm'
  const review = text('计划完成', 'Review')
  return <Group gap={compact ? 4 : 'xs'}>
    <Button component={Link} to={path} {...link(key)} aria-description={description} size={size} variant={compact ? 'subtle' : 'light'}>
      {text('计划制定', 'Plan')}
    </Button>
    {needsInput(entry) ? <Button disabled size={size} variant="default" title={text('请先保存计划制定内容', 'Save the plan first')}>{review}</Button>
      : <Button component={Link} to={`${path}&review=1`} {...link(key, true)} aria-description={description}
        size={size} variant={compact ? 'subtle' : 'light'}>{review}</Button>}
  </Group>
}

function Status({ node, today }: { node: PlanNode; today: string }) {
  const text = useBilingualText()
  const status = planStatus(node.entry, today)
  const [label, color] = {
    pending: [text('待制定', 'Not planned'), 'gray'], future: [text('未开始', 'Upcoming'), 'gray'],
    active: [text('执行中', 'Active'), undefined], due: [text('待复盘', 'Due'), 'orange'],
    overdue: [text('逾期', 'Overdue'), 'red'], reviewed: [text('已复盘', 'Reviewed'), 'gray'],
  }[status]
  return <Group gap={6}>
    <Badge color={color} variant="light" c={color === 'gray' ? 'dimmed' : undefined}
      leftSection={status === 'reviewed' && <Icon path={mdiCheck} size={0.6} aria-hidden />}>{label}</Badge>
    {(status === 'due' || status === 'overdue') && <Text size="xs" c="dimmed">
      {text('复盘截止', 'Review by')} {deadline(node.entry)}
    </Text>}
  </Group>
}

function useAmountColumns() {
  const text = useBilingualText()
  const { money, grossProfitMoney } = usePlanLabels()
  return [
    { label: text('业绩', 'Sales'), title: text('已完成业绩', 'Actual sales'), icon: mdiChartLine,
      actual: 'completedPerformance', goal: 'performanceGoal', money },
    { label: text('毛利', 'Gross profit'), title: text('实际毛利', 'Actual gross profit'), icon: mdiCashPlus,
      actual: 'completedGrossProfit', goal: 'grossProfitGoal', money: grossProfitMoney },
    { label: text('商机金额', 'Opportunity amount'), title: text('实际商机金额', 'Actual opportunity amount'), icon: mdiBullseyeArrow,
      actual: 'completedAmount', goal: 'opportunityAmount', money },
  ] as const
}

type AmountColumn = ReturnType<typeof useAmountColumns>[number]

function Amount({ node, column, summary }: { node: PlanNode; column: AmountColumn; summary?: boolean }) {
  const text = useBilingualText()
  const { breakdown, periodLabel } = usePlanLabels()
  const { entry, ancestors } = node
  if (needsInput(entry)) return '—'
  const { label, money } = column
  const actual = entry[column.actual]
  const goal = entry[column.goal]
  const opportunity = column.goal === 'opportunityAmount'
  const parentPlan = ancestors.at(-1)?.entry
  const parent = parentPlan && !needsInput(parentPlan) ? parentPlan.opportunityAmount : null
  const rate = actual === null ? null : percent({ count: actual, goal }, 2)
  const source = opportunity && entry.kind !== 'week' && parent !== null && breakdown(entry, goal, parent)
  const value = actual === null ? '—' : money(actual)
  const lossColor = actual !== null && actual < 0 ? 'var(--mantine-color-error)' : undefined
  const attainment = text(`${label}达成率`, `${label} attainment`)
  if (!summary) return <Stack gap={3}>
    <div className={classes.result}>
      <Text size="sm" fw={600} c={lossColor}>{value} <Text inherit span fw={400} c="dimmed" display="inline-block">/ {money(goal)}</Text></Text>
      <Text size="sm" fw={600} c={lossColor} title={attainment}>{rateText(rate)}</Text>
    </div>
    {opportunity && entry.kind === 'week' && <Text size="xs" c="dimmed">
      {text('占月目标', 'Share of month')} {actual === null ? '—' : monthlyShare(actual, parent).text}
    </Text>}
    {source && <Text size="xs" c="dimmed">{source}</Text>}
  </Stack>
  const progress = rate === null ? null : Math.max(0, Math.min(100, rate))
  return <div className={classes.amount} role="group" aria-label={label}>
    <Group justify="space-between" gap="xs">
      <MetricLabel icon={column.icon}>{column.title}</MetricLabel>
      <Text size="sm" c="dimmed">{text('达成率', 'Attainment')} <Text span inherit fw={600} c={lossColor ?? 'var(--mantine-color-text)'}>{rateText(rate)}</Text></Text>
    </Group>
    <Group gap="xs" align="baseline" mt="xs">
      <Text className={classes.value} fw={650} c={lossColor}>{value}</Text>
      <Text size="sm" c="dimmed">/ {text('目标', 'Target')} {money(goal)}</Text>
    </Group>
    {(progress !== null || source) && <Stack gap="xs" mt="xs">
      {progress !== null && <Progress.Root size={6} bg="var(--app-list-pressed)">
        <Progress.Section color="var(--app-measure)" value={progress} withAria={false} role="progressbar"
          aria-valuenow={progress} aria-valuetext={rateText(rate)} aria-label={`${periodLabel(entry)} · ${attainment}`} />
      </Progress.Root>}
      {source && <Text size="sm" c="dimmed">{text('目标分解：', 'Target breakdown: ')}{source}</Text>}
    </Stack>}
  </div>
}

export function PlanLedger({ rows, kind, today, link, fullDates = false }: LedgerProps & {
  rows: PlanNode[]; kind: PlanKind; fullDates?: boolean
}) {
  const text = useBilingualText()
  const { names, current, treeLabel, periodLabel } = usePlanLabels()
  const columns = useAmountColumns()
  const status = text('状态', 'Status')
  const format = <Text span display="block" size="xs" fw={400} c="dimmed">{text('完成 / 目标 · 达成率', 'Actual / Target · Rate')}</Text>
  return <div className={responsive.wide}>
    <BusinessTable variant="metrics" layout="fixed" horizontalSpacing="sm" stickyHeader
      aria-label={text(`${names[kind]}列表`, `${names[kind]} list`)}>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col" w="23%">{text('计划周期', 'Period')}</Table.Th>
        <Table.Th scope="col" w="14%">{status}</Table.Th>
        {columns.map(({ goal, label }) => <Table.Th key={goal} scope="col" ta="right">{label} {format}</Table.Th>)}
      </Table.Tr></Table.Thead>
      <Table.Tbody>{rows.map((node) => {
        const { entry, key } = node
        const present = entry.start <= today && today <= entry.end
        return <Table.Tr key={key} className={classes.row} data-current={present || undefined}>
          <Table.Td className={responsive.full}>
            <Stack gap={4}>
              <Group gap="xs">
                <Text size="sm" fw={600}>{fullDates || entry.start.slice(0, 4) !== entry.end.slice(0, 4) ? periodLabel(entry) : treeLabel(entry)}</Text>
                {present && <Badge variant="light">{current[kind]}</Badge>}
              </Group>
              <PlanActions node={node} link={link} compact />
            </Stack>
          </Table.Td>
          <Table.Td data-label={status} className={responsive.full}><Status node={node} today={today} /></Table.Td>
          {columns.map((column) => <Table.Td key={column.goal} data-label={column.label} ta="right">
            <Amount node={node} column={column} />
          </Table.Td>)}
        </Table.Tr>
      })}</Table.Tbody>
    </BusinessTable>
  </div>
}

export function PlanScope({ scope, today, link }: LedgerProps & { scope: PlanNode }) {
  const text = useBilingualText()
  const { periodLabel, names } = usePlanLabels()
  const columns = useAmountColumns()
  const { entry, children } = scope
  const kind = planKinds[planKinds.indexOf(entry.kind) + 1]
  return <section aria-label={text('所选计划', 'Selected plan')} className={classes.scope}>
    <Group justify="space-between" gap="sm" mih="var(--app-toolbar-field-size)">
      <Group gap="sm">
        <Title order={2} fz="var(--app-section-title-size)" fw={600}>{periodLabel(entry)}</Title>
        <Text size="sm" c="dimmed">{entry.start} – {entry.end}</Text>
        <Status node={scope} today={today} />
      </Group>
      <PlanActions node={scope} link={link} />
    </Group>
    {!needsInput(entry) && <div className={classes.summary}>
      {columns.map((column) => <Amount key={column.goal} node={scope} column={column} summary />)}
    </div>}
    <Group gap="xs" mb="sm" mt="lg">
      <Title order={3} fz="var(--app-section-title-size)" fw={600}>{names[kind]}</Title>
      <Text c="dimmed" size="sm">{text(`${children.length} 份`, String(children.length))}</Text>
    </Group>
    {children.length ? <PlanLedger rows={children} kind={kind} today={today} link={link} /> :
      <Empty appearance="panel" mdiPath={mdiCalendarMonthOutline}
        title={text(`还没有${names[kind]}`, `No ${names[kind].toLowerCase()}s yet`)} />}
  </section>
}
