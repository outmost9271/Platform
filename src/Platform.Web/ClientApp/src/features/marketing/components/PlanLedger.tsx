import { Badge, Button, Group, Progress, Stack, Table, Text, Title } from '@mantine/core'
import { mdiCalendarMonthOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { MouseEventHandler, Ref } from 'react'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import responsive from '@Shared/styles/ResponsiveTable.module.css'
import table from '@Shared/styles/Table.module.css'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { percent, rateText } from '../model/board'
import { monthlyShare, needsInput, opportunityTarget, planKinds, type Period, type PlanKind } from '../model/plans'
import { deadline, planStatus } from '../model/planStatus'
import { availableChild, type PlanNode } from '../model/planTree'
import { entryPath } from '../public/planLinks'
import classes from '../PlanCalendar.module.css'

type LedgerProps = {
  today: string
  link: (key: string) => { state: { listKey: string }; onClick: MouseEventHandler; ref?: Ref<HTMLAnchorElement> }
}

function destination({ entry }: PlanNode, today: string) {
  return entryPath(entry) + (entry.closedAt || entry.end < today ? '&review=1' : '')
}

function Status({ node, today }: { node: PlanNode; today: string }) {
  const text = useBilingualText()
  const status = planStatus(node.entry, today)
  const [label, color] = {
    pending: [text('待填写', 'Not filled in'), 'orange'], future: [text('未开始', 'Upcoming'), 'gray'],
    active: [text('执行中', 'Active'), 'blue'], due: [text('待完结', 'Due'), 'orange'],
    overdue: [text('逾期', 'Overdue'), 'red'], closed: [text('已完结', 'Closed'), 'teal'],
  }[status]
  return <Group gap={6}>
    <Badge color={color} variant="light">{label}</Badge>
    {needsInput(node.entry) && status !== 'pending' && <Text size="xs" c="dimmed">{text('未填报', 'Not submitted')}</Text>}
    {(status === 'due' || status === 'overdue') && <Text size="xs" c="dimmed">
      {text('完结截止', 'Close by')} {deadline(node.entry)}
    </Text>}
  </Group>
}

function Amount({ node, sales, summary }: { node: PlanNode; sales?: boolean; summary?: boolean }) {
  const text = useBilingualText()
  const { money, breakdown, periodLabel } = usePlanLabels()
  const { entry, ancestors } = node
  const label = sales ? text('业绩', 'Sales') : text('商机金额', 'Opportunity amount')
  const actual = sales ? entry.completedPerformance : entry.completedAmount
  const goal = sales ? entry.performanceGoal : opportunityTarget(entry)
  const parent = ancestors.at(-1)?.entry.opportunityAmount ?? null
  if (needsInput(entry)) return '—'
  if (goal === null) return <Stack gap={3}>
    <Text fw={600} size="sm">{actual === null ? '—' : money(actual)}</Text>
    <Text size="xs" c="dimmed">{text('占月目标', 'Share of month')} {actual === null ? '—' : monthlyShare(actual, parent).text}</Text>
  </Stack>
  const rate = actual === null ? null : percent({ count: actual, goal }, 2)
  const source = !sales && parent !== null && breakdown(entry, goal, parent)
  const value = actual === null ? '—' : money(actual)
  const attainment = text(`${label}达成率`, `${label} attainment`)
  if (!summary) return <Stack gap={3}>
    <Group justify="flex-end" gap="sm" align="baseline">
      <Text size="sm" fw={600}>{value} <Text inherit span fw={400} c="dimmed">/ {money(goal)}</Text></Text>
      <Text size="sm" fw={600} miw="4.5rem" title={attainment}>{rateText(rate)}</Text>
    </Group>
    {source && <Text size="xs" c="dimmed">{source}</Text>}
  </Stack>
  return <Stack className={classes.amount} gap="xs" role="group" aria-label={label}>
    <Group justify="space-between" gap="xs" align="baseline">
      <Text size="sm" fw={600}>{sales ? text('已完成业绩', 'Actual sales') : text('实际商机金额', 'Actual opportunity amount')}</Text>
      <Text size="sm" c="dimmed">{text('达成率', 'Attainment')} <Text span inherit fw={600} c="var(--mantine-color-text)">{rateText(rate)}</Text></Text>
    </Group>
    <Group gap="xs" align="baseline">
      <Text className={classes.value} fw={650}>{value}</Text>
      <Text size="sm" c="dimmed">/ {text('目标', 'Target')} {money(goal)}</Text>
    </Group>
    {rate !== null && <Progress size={6} value={Math.min(100, rate)} bg="var(--app-list-pressed)"
      aria-valuetext={rateText(rate)} aria-label={`${periodLabel(entry)} · ${attainment}`} />}
    {source && <Text size="sm" c="dimmed">{text('目标分解：', 'Target breakdown: ')}{source}</Text>}
  </Stack>
}

export function PlanLedger({ rows, kind, today, link, fullDates = false }: LedgerProps & {
  rows: PlanNode[]; kind: PlanKind; fullDates?: boolean
}) {
  const text = useBilingualText()
  const { names, current, treeLabel, periodLabel } = usePlanLabels()
  const weekly = kind === 'week'
  const status = text('状态', 'Status')
  const sales = text('业绩', 'Sales')
  const opportunities = weekly ? text('实际商机金额', 'Actual opportunity amount') : text('商机金额', 'Opportunity amount')
  const format = <Text span size="xs" fw={400} c="dimmed">{text('完成 / 目标 · 达成率', 'Actual / Target · Rate')}</Text>
  return <div className={responsive.regular}>
    <BusinessTable variant="clickable" tabularNums layout="fixed" horizontalSpacing="sm" stickyHeader
      aria-label={text(`${names[kind]}列表`, `${names[kind]} list`)}>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col" w={weekly ? '25%' : '19%'}>{text('计划周期', 'Period')}</Table.Th>
        <Table.Th scope="col" w="18%">{status}</Table.Th>
        <Table.Th scope="col" ta="right" w={weekly ? '33%' : undefined}>{sales} {format}</Table.Th>
        <Table.Th scope="col" ta="right">{opportunities} {!weekly && format}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{rows.map((node) => {
        const { entry, key } = node
        const present = entry.start <= today && today <= entry.end
        const props = link(key)
        return <Table.Tr key={key} className={classes.row} data-current={present || undefined} data-located={props.ref ? true : undefined}>
          <Table.Td className={responsive.full}>
            <Group gap="xs">
              <Link to={destination(node, today)} {...props} className={table.trigger} aria-label={`${names[kind]} · ${periodLabel(entry)}`}>
                {fullDates || entry.start.slice(0, 4) !== entry.end.slice(0, 4) ? periodLabel(entry) : treeLabel(entry)}
              </Link>
              {present && <Badge variant="light">{current[kind]}</Badge>}
            </Group>
          </Table.Td>
          <Table.Td data-label={status} className={responsive.full}><Status node={node} today={today} /></Table.Td>
          <Table.Td data-label={sales} ta="right"><Amount node={node} sales /></Table.Td>
          <Table.Td data-label={opportunities} ta="right"><Amount node={node} /></Table.Td>
        </Table.Tr>
      })}</Table.Tbody>
    </BusinessTable>
  </div>
}

export function PlanScope({ scope, today, link, create }: LedgerProps & {
  scope: PlanNode; create: (initial: Period, button: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const { periodLabel, names, action } = usePlanLabels()
  const { entry, children } = scope
  const kind = planKinds[planKinds.indexOf(entry.kind) + 1]
  const initial = availableChild(scope, today)
  const open = entry.closedAt ? text('查看完结记录', 'View archive') : entry.end < today ? text('完结复盘', 'Review and close')
    : action(entry.kind, '查看', 'View')
  return <section aria-label={text('所选计划', 'Selected plan')} className={classes.scope}>
    <Group justify="space-between" gap="sm">
      <Group gap="sm">
        <Title order={2} size="h2">{periodLabel(entry)}</Title>
        <Status node={scope} today={today} />
      </Group>
      <Button component={Link} to={destination(scope, today)} {...link(scope.key)}>{open}</Button>
    </Group>
    <Text size="sm" c="dimmed" mt={4}>{entry.start} – {entry.end}</Text>
    <div className={classes.summary}>
      <Amount node={scope} sales summary />
      <Amount node={scope} summary />
    </div>
    <Group justify="space-between" gap="sm" mb="sm" mih={36}>
      <Group gap="xs">
        <Title order={3} size="h4">{names[kind]}</Title>
        <Text c="dimmed" size="sm">{text(`${children.length} 份`, String(children.length))}</Text>
      </Group>
      {initial && <Button variant="light" aria-haspopup="dialog" leftSection={<Icon path={mdiPlus} size={0.8} aria-hidden="true" />}
        onClick={(event) => create(initial, event.currentTarget)}>{action(kind, '新建', 'New')}</Button>}
    </Group>
    {children.length ? <PlanLedger rows={children} kind={kind} today={today} link={link} /> :
      <Empty appearance="panel" mdiPath={mdiCalendarMonthOutline}
        title={text(`还没有${names[kind]}`, `No ${names[kind].toLowerCase()}s yet`)} />}
  </section>
}
