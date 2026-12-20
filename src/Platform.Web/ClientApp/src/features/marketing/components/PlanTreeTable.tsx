import { Badge, Button, Progress, Stack, Table, Text } from '@mantine/core'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useRef, type MouseEventHandler } from 'react'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable, TreeTableNode } from '@Shared/ui/BusinessTable'
import responsive from '@Shared/styles/ResponsiveTable.module.css'
import table from '@Shared/styles/Table.module.css'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { percent } from '../model/board'
import { monthlyShare, needsInput, opportunityTarget, type Period } from '../model/plans'
import { deadline, type PlanFilter } from '../model/planStatus'
import { availableChild, planRows, type PlanNode } from '../model/planTree'
import { entryPath } from '../public/planLinks'
import classes from '../Plans.module.css'

export type Creation = { initial: Period; parent?: Period }

function RateCell({ period, label, actual, goal }: { period: string; label: string; actual: number | null; goal: number | null }) {
  const rate = actual === null || goal === null ? null : percent({ count: actual, goal }, 2)
  return <Table.Td data-label={label} ta="right">
    {rate === null ? '—' : <Stack gap={4}>
      <Text span size="sm" fw={600}>{rate}%</Text>
      <Progress aria-label={`${period} · ${label}`} size={5} value={Math.min(100, rate)} />
    </Stack>}
  </Table.Td>
}

export function PlanTreeTable({ roots, filter, expanded, toggle, highlight, today, detailLink, create }: {
  roots: PlanNode[]; filter: PlanFilter; expanded: ReadonlySet<string>; toggle: (key: string) => void; highlight?: string; today: string
  detailLink: (key: string) => { state: { listKey: string }; onClick: MouseEventHandler }
  create: (creation: Creation, trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const { current, periodLabel, treeLabel, money, breakdown, action, names } = usePlanLabels()
  const selected = useRef<HTMLAnchorElement>(null)
  const rows = planRows(roots, expanded, filter, today)
  const filtered = filter !== 'all'
  const located = rows.some(({ node }) => node.key === highlight)
  useEffect(() => {
    if (!located) return
    selected.current?.focus({ preventScroll: true })
    selected.current?.closest('tr')?.scrollIntoView({ block: 'nearest' })
  }, [highlight, located, expanded])

  const states = {
    pending: [text('待填写', 'Not filled in'), 'orange'], future: [text('未开始', 'Upcoming'), 'gray'],
    active: [text('执行中', 'Active'), 'blue'], due: [text('待完结', 'Due'), 'orange'],
    overdue: [text('逾期', 'Overdue'), 'red'], closed: [text('已完结', 'Closed'), 'teal'],
  }
  const goal = text('商机目标', 'Opportunity target')
  const source = text('商机目标分解', 'Opportunity target breakdown')
  const completed = text('商机完成', 'Actual opportunities')
  const attainment = text('商机达成率', 'Opportunity attainment')
  const performanceGoal = text('业绩目标', 'Sales target')
  const performance = text('业绩完成', 'Actual sales')
  const performanceRate = text('业绩达成率', 'Sales attainment')

  function addButton(node: PlanNode) {
    const initial = availableChild(node, today)
    if (!initial) return
    const parent = node.entry
    const label = action(initial.kind, '新建', 'New')
    return <Button size="compact-xs" variant="subtle" type="button" aria-haspopup="dialog"
      leftSection={<Icon path={mdiPlus} size={0.68} aria-hidden="true" />}
      aria-label={`${label} · ${periodLabel(parent)}`}
      onClick={(event) => create({ initial, parent }, event.currentTarget)}>{label}</Button>
  }

  return <div className={responsive.wide}>
    <BusinessTable variant="tree" layout="fixed" horizontalSpacing={8} aria-label={text('计划列表', 'Plans')} stickyHeader>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col" w="24%">{text('计划周期', 'Plan period')}</Table.Th>
        <Table.Th scope="col" w="12%" ta="right">{goal}</Table.Th>
        <Table.Th scope="col" w="12%">{source}</Table.Th>
        <Table.Th scope="col" w="12%" ta="right">{completed}</Table.Th>
        <Table.Th scope="col" w="8%" ta="right">{attainment}</Table.Th>
        <Table.Th scope="col" w="12%" ta="right">{performanceGoal}</Table.Th>
        <Table.Th scope="col" w="12%" ta="right">{performance}</Table.Th>
        <Table.Th scope="col" ta="right">{performanceRate}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{rows.map(({ node, status }) => {
        const { key, entry, children, ancestors } = node
        const parentAmount = ancestors.at(-1)?.entry.opportunityAmount ?? null
        const open = expanded.has(key)
        const fullName = `${names[entry.kind]} · ${periodLabel(entry)}`
        const isCurrent = entry.start <= today && today <= entry.end
        const filled = !needsInput(entry)
        const actual = filled ? entry.completedAmount : null
        const target = opportunityTarget(entry)
        const sales = filled ? entry.completedPerformance : null
        const title = filtered ? fullName : treeLabel(entry)
        const [label, color] = states[status]
        const due = status === 'due' || status === 'overdue'
        const to = entryPath(entry) + (due || status === 'closed' ? '&review=1' : '')
        const badge = <Badge component="span" color={color} variant="light">{label}</Badge>
        return <Table.Tr key={key} data-plan-kind={entry.kind} data-highlight={highlight === key || undefined} className={classes.planRow}>
          <Table.Td className={responsive.full}>
            <TreeTableNode depth={filtered ? 0 : ancestors.length} expanded={!filtered && children.length ? open : undefined} onToggle={() => toggle(key)}
              toggleLabel={open ? text(`收起${fullName}`, `Collapse ${fullName}`) : text(`展开${fullName}`, `Expand ${fullName}`)}
              action={addButton(node)}>
              <Link to={to} {...detailLink(key)} className={table.trigger} aria-label={fullName} aria-description={label}
                ref={highlight === key ? selected : undefined}>
                {title}{isCurrent && <Badge component="span" ms="xs" variant="light">{current[entry.kind]}</Badge>}
              </Link>
              {status !== 'pending' && badge}
              {due && <Text span c="dimmed" size="xs">{text('完结截止', 'Close by')} {deadline(entry)}</Text>}
            </TreeTableNode>
          </Table.Td>
          <Table.Td data-label={goal} ta="right">{target === null ? '—' : money(target)}</Table.Td>
          <Table.Td data-label={source} c="dimmed">{target === null ? '—' : breakdown(entry, target, parentAmount)}</Table.Td>
          <Table.Td data-label={completed} ta="right">
            {actual === null ? '—' : money(actual)}
            {entry.kind === 'week' && actual !== null && <Text size="xs" c="dimmed">
              {text('占月目标', 'Share of month')} {monthlyShare(actual, parentAmount).text}
            </Text>}
          </Table.Td>
          <RateCell period={fullName} label={attainment} actual={actual} goal={target} />
          <Table.Td data-label={performanceGoal} ta="right">
            {filled ? money(entry.performanceGoal) : status === 'pending' ? badge : text('未填报', 'Not submitted')}
          </Table.Td>
          <Table.Td data-label={performance} ta="right">{sales === null ? '—' : money(sales)}</Table.Td>
          <RateCell period={fullName} label={performanceRate} actual={sales} goal={entry.performanceGoal} />
        </Table.Tr>
      })}</Table.Tbody>
    </BusinessTable>
  </div>
}
