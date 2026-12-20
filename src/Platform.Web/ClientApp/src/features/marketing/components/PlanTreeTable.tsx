import { Badge, Button, Group, Progress, Table, Text } from '@mantine/core'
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
import { needsInput, opportunityTarget, type Period } from '../model/plans'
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
  const selected = useRef<HTMLAnchorElement>(null)
  const rows = visiblePlans(roots, expanded)
  const located = rows.some((node) => node.key === highlight)
  useEffect(() => {
    if (!located) return
    selected.current?.focus({ preventScroll: true })
    selected.current?.closest('tr')?.scrollIntoView({ block: 'nearest' })
  }, [highlight, located, expanded])

  const performance = text('业绩金额', 'Performance target')
  const goal = text('商机目标金额', 'Opportunity target')
  const source = text('目标分解', 'Target breakdown')
  const completed = text('已完成金额', 'Actual amount')
  const attainment = text('达成率', 'Attainment')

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
    <BusinessTable variant="tree" layout="fixed" aria-label={text('计划列表', 'Plans')} stickyHeader>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col" w="26%">{text('计划周期', 'Plan period')}</Table.Th>
        <Table.Th scope="col" w="14%" ta="right">{performance}</Table.Th>
        <Table.Th scope="col" w="14%" ta="right">{goal}</Table.Th>
        <Table.Th scope="col" w="19%">{source}</Table.Th>
        <Table.Th scope="col" w="14%" ta="right">{completed}</Table.Th>
        <Table.Th scope="col" ta="right">{attainment}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{rows.map((node) => {
        const { key, entry, children, ancestors } = node
        const parentAmount = ancestors.at(-1)?.entry.opportunityAmount ?? null
        const open = expanded.has(key)
        const fullName = `${names[entry.kind]} · ${periodLabel(entry)}`
        const isCurrent = entry.start <= today && today <= entry.end
        const filled = !needsInput(entry)
        const actual = filled ? entry.completedAmount : null
        const target = opportunityTarget(entry)
        const rate = actual != null ? percent({ count: actual, goal: target }, 2) : null
        const title = treeLabel(entry)
        return <Table.Tr key={key} data-plan-kind={entry.kind} data-highlight={highlight === key || undefined} className={classes.planRow}>
          <Table.Td className={responsive.full}>
            <TreeTableNode depth={ancestors.length} expanded={children.length ? open : undefined} onToggle={() => toggle(key)}
              toggleLabel={open ? text(`收起${fullName}`, `Collapse ${fullName}`) : text(`展开${fullName}`, `Expand ${fullName}`)}
              action={addButton(node)}>
              <Link to={entryPath(entry)} {...detailLink} className={table.trigger} aria-label={fullName}
                ref={highlight === key ? selected : undefined}>
                {title}{isCurrent && <Badge component="span" ms="xs" variant="light">{current[entry.kind]}</Badge>}
              </Link>
            </TreeTableNode>
          </Table.Td>
          <Table.Td data-label={performance} ta="right">
            {filled ? money(entry.performanceGoal)
              : <Badge variant="light" color="orange">{text('待填写', 'Not filled in')}</Badge>}
          </Table.Td>
          <Table.Td data-label={goal} ta="right">{entry.kind === 'week' ? '—' : money(entry.opportunityAmount)}</Table.Td>
          <Table.Td data-label={source} c="dimmed">{filled ? breakdown(entry, target, parentAmount) : '—'}</Table.Td>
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
