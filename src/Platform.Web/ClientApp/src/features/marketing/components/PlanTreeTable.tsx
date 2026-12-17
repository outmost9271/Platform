import { Badge, Button, Group, Progress, Table, Text } from '@mantine/core'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useRef, type MouseEventHandler } from 'react'
import { Link, useLocation } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable, TreeTableNode } from '@Shared/ui/BusinessTable'
import responsive from '@Shared/styles/ResponsiveTable.module.css'
import table from '@Shared/styles/Table.module.css'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { percent } from '../model/board'
import { needsInput, type Period } from '../model/plans'
import { availableChild, visiblePlans, type PlanNode } from '../model/planTree'
import { entryPath } from '../public/planLinks'
import classes from '../Plans.module.css'

export type Creation = { initial: Period; parent?: Period }

export function PlanTreeTable({ roots, expanded, toggle, highlight, today, detailLink, create }: {
  roots: PlanNode[]; expanded: ReadonlySet<string>; toggle: (key: string) => void; highlight?: string; today: string
  detailLink: { state: { listKey: string }; onClick: MouseEventHandler }
  create: (creation: Creation, trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const { current, periodLabel, treeLabel, money, breakdown, action, names } = usePlanLabels()
  const { pathname } = useLocation()
  const selected = useRef<HTMLAnchorElement>(null)
  const rows = visiblePlans(roots, expanded)
  const located = rows.some((node) => node.key === highlight && node.entry)
  useEffect(() => {
    if (!located) return
    selected.current?.focus({ preventScroll: true })
    selected.current?.closest('tr')?.scrollIntoView({ block: 'nearest' })
  }, [highlight, located, expanded])

  const goal = text('商机目标金额', 'Opportunity target')
  const source = text('目标分解', 'Target breakdown')
  const completed = text('已完成金额', 'Actual amount')
  const attainment = text('达成率', 'Attainment')

  function addButton(node: PlanNode) {
    if (node.ancestors.some((ancestor) => !ancestor.entry)) return
    const initial = node.entry ? availableChild(node, today) : node.period
    if (!initial) return
    const parent = node.entry ? node.period : node.ancestors.at(-1)?.period
    const label = node.entry ? action(initial.kind, '新建', 'New') : action(initial.kind, '补建', 'Create missing')
    return <Button size="compact-xs" variant="subtle" type="button" aria-haspopup="dialog"
      leftSection={<Icon path={mdiPlus} size={0.68} aria-hidden="true" />}
      aria-label={`${label} · ${periodLabel(node.period)}`}
      onClick={(event) => create({ initial, parent }, event.currentTarget)}>{label}</Button>
  }

  return <div className={responsive.wide}>
    <BusinessTable variant="tree" layout="fixed" aria-label={text('计划列表', 'Plans')} stickyHeader>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col" w="30%">{text('计划周期', 'Plan period')}</Table.Th>
        <Table.Th scope="col" w="16%" ta="right">{goal}</Table.Th>
        <Table.Th scope="col" w="23%">{source}</Table.Th>
        <Table.Th scope="col" w="16%" ta="right">{completed}</Table.Th>
        <Table.Th scope="col" ta="right">{attainment}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{rows.map((node) => {
        const { key, period, entry, children, ancestors } = node
        const parent = ancestors.at(-1)?.entry
        const parentAmount = parent && !needsInput(parent) ? parent.opportunityAmount : null
        const open = expanded.has(key)
        const fullName = `${names[period.kind]} · ${periodLabel(period)}`
        const isCurrent = period.start <= today && today <= period.end
        const filled = entry && !needsInput(entry)
        const actual = filled ? entry.completedAmount : null
        const rate = actual != null && entry ? percent({ count: actual, goal: entry.opportunityAmount }, 2) : null
        const title = treeLabel(period)
        return <Table.Tr key={key} data-plan-kind={period.kind} data-highlight={highlight === key || undefined} className={classes.planRow}>
          <Table.Td className={responsive.full}>
            <TreeTableNode depth={ancestors.length} expanded={children.length ? open : undefined} onToggle={() => toggle(key)}
              toggleLabel={open ? text(`收起${fullName}`, `Collapse ${fullName}`) : text(`展开${fullName}`, `Expand ${fullName}`)}
              action={addButton(node)}>
              {entry ? <Link to={entryPath(pathname, entry)} {...detailLink} className={table.trigger} aria-label={fullName}
                ref={highlight === key ? selected : undefined}>
                {title}{isCurrent && <Badge component="span" ms="xs" variant="light">{current[period.kind]}</Badge>}
              </Link> : <Text span size="sm" c="dimmed">{title}</Text>}
            </TreeTableNode>
          </Table.Td>
          <Table.Td data-label={goal} ta="right">
            {!entry ? <Text size="sm" c="dimmed">{text('未创建', 'Not created')}</Text> : filled ? money(entry.opportunityAmount)
              : <Badge variant="light" color="orange">{text('待填写', 'Not filled in')}</Badge>}
          </Table.Td>
          <Table.Td data-label={source} c="dimmed">{filled ? breakdown(period, entry.opportunityAmount, parentAmount) : '—'}</Table.Td>
          <Table.Td data-label={completed} ta="right">{actual == null ? '—' : money(actual)}</Table.Td>
          <Table.Td data-label={attainment} ta="right">
            {rate == null ? '—' : <Group justify="flex-end" wrap="nowrap" gap="xs">
              <Progress flex={1} aria-label={`${fullName} · ${attainment}`} size={5} value={Math.min(100, rate)} />
              <Text span size="sm" fw={600} miw="4.5rem">{rate}%</Text>
            </Group>}
          </Table.Td>
        </Table.Tr>
      })}</Table.Tbody>
    </BusinessTable>
  </div>
}
