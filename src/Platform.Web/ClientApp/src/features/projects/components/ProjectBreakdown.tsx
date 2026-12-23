import { Button, Group, SegmentedControl, Stack, Table, Text, Title } from '@mantine/core'
import { mdiArrowDown, mdiArrowUp, mdiUnfoldMoreHorizontal } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState, type ReactNode } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { ListFooter } from '@Shared/ui/ListFooter'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { financials, rateText, type Dimension, type ProfitBasis, type ProjectBoardData, type ProjectGroup, type ProjectMetrics } from '../model/projectBoard'
import css from './ProjectBoard.module.css'

const pageSize = 10
const columns = ['count', 'won', 'winRate', 'opportunityAmount', 'approvedAmount', 'contractAmount', 'cost', 'profit', 'margin'] as const
type Column = typeof columns[number]

function columnKind(column: Column) {
  if (column === 'count' || column === 'won') return 'count'
  return column === 'winRate' || column === 'margin' ? 'rate' : 'money'
}

export function ProjectBreakdown({ data, basis, dimension, setDimension, label, drill, money }: {
  data: ProjectBoardData
  dimension: Dimension
  setDimension: (dimension: Dimension) => void
  basis: ProfitBasis
  label: (dimension: Dimension, group: ProjectGroup) => string
  drill: (dimension: Dimension, group: ProjectGroup) => (() => void) | undefined
  money: (amount: number | null) => ReactNode
}) {
  const text = useBilingualText()
  const [sort, setSort] = useState<{ column: Column; ascending: boolean } | null>(null)
  const [page, setPage] = useState(1)
  const title = text('分组对比', 'Group comparison')
  const groups: Record<Dimension, string> = {
    owners: text('负责销售', 'Owner'), months: text('预签月份', 'Signing month'), stages: text('项目阶段', 'Stage'),
    types: text('项目类型', 'Type'), statuses: text('项目状态', 'Status'), results: text('项目结果', 'Outcome'),
  }
  const labels: Record<Column, string> = {
    count: text('项目数', 'Projects'), won: text('赢单数', 'Wins'), winRate: text('赢单率', 'Win rate'),
    opportunityAmount: text('商机金额', 'Opportunity'), approvedAmount: text('生效报价', 'Approved'), contractAmount: text('合同金额', 'Contracts'),
    cost: basis === 'contracts' ? text('合同成本', 'Contract cost') : text('报价成本', 'Quote cost'),
    profit: basis === 'contracts' ? text('合同毛利', 'Contract profit') : text('报价毛利', 'Quote profit'), margin: text('毛利率', 'Margin'),
  }
  const order = sort ?? (dimension === 'owners' ? { column: 'opportunityAmount', ascending: false } as const : null)
  function measure(metrics: ProjectMetrics, column: Column) {
    return column === 'cost' || column === 'profit' || column === 'margin' ? financials(metrics, basis)[column] : metrics[column]
  }
  const rows = order ? data[dimension].toSorted((a, b) => {
    const x = measure(a.metrics, order.column)
    const y = measure(b.metrics, order.column)
    if (x === null || y === null) return Number(x === null) - Number(y === null)
    return order.ascending ? x - y : y - x
  }) : data[dimension]
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)))
  const cells = (metrics: ProjectMetrics) => {
    return columns.map(column => {
      const value = measure(metrics, column)
      const kind = columnKind(column)
      const display = kind === 'count' ? value : kind === 'rate' ? rateText(value) : money(value)
      return <Table.Td key={column} data-label={labels[column]} ta="right" data-sorted={order?.column === column || undefined}
        data-money={kind === 'money' || undefined}
        data-negative={value !== null && value < 0}>
        {display}
      </Table.Td>
    })
  }
  return <Stack component="section" aria-label={title} gap="sm" miw={0}>
    <Group gap="md">
      <Title order={3} size="md">{title}</Title>
      <SegmentedControl<Dimension> aria-label={text('分组维度', 'Group by')} value={dimension} data={Object.entries(groups).map(([value, name]) =>
        ({ value: value as Dimension, label: name }))} onChange={next => { setDimension(next); setSort(null); setPage(1) }} />
      <Text ms="auto" c="dimmed" size="xs">{text('金额含税 · 合计不受分页影响', 'Tax-inclusive amounts · Totals cover all pages')}</Text>
    </Group>
    <div className={table.wide}>
      <BusinessTable variant="metrics" aria-label={title} horizontalSpacing="xs" layout="fixed" className={css.metrics}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w="14%">{groups[dimension]}</Table.Th>
          {columns.map(column => {
            const active = order?.column === column
            const kind = columnKind(column)
            return <Table.Th key={column} ta="right" scope="col" w={kind === 'count' ? '5rem' : kind === 'rate' ? '5.75rem' : undefined}
              data-money={kind === 'money' || undefined}
              aria-sort={active ? order.ascending ? 'ascending' : 'descending' : undefined}>
              <Button type="button" size="compact-sm" variant={active ? 'light' : 'default'}
                className={css.sort} classNames={{ label: css.sortLabel }} onClick={() => {
                  setSort({ column, ascending: active && !order.ascending })
                  setPage(1)
                }}>
                {labels[column]}<Icon size={0.65} aria-hidden path={active ? order.ascending ? mdiArrowUp : mdiArrowDown : mdiUnfoldMoreHorizontal} />
              </Button>
            </Table.Th>
          })}
        </Table.Tr></Table.Thead>
        <Table.Tbody>{rows.slice((current - 1) * pageSize, current * pageSize).map(group => {
          const name = label(dimension, group)
          const open = drill(dimension, group)
          return <Table.Tr key={group.key}>
            <Table.Td className={table.full}>{open ? <TableTrigger aria-label={text(`查看${name}的项目`, `View projects for ${name}`)}
              onClick={open}>{name}</TableTrigger> : name}</Table.Td>
            {cells(group.metrics)}
          </Table.Tr>
        })}</Table.Tbody>
        <Table.Tfoot><Table.Tr><Table.Td className={table.full}>{text('合计', 'Total')}</Table.Td>{cells(data.summary)}</Table.Tr></Table.Tfoot>
      </BusinessTable>
    </div>
    {rows.length > pageSize && <ListFooter total={rows.length} page={current} pageSize={pageSize} onPageChange={setPage}>
      {text(`共 ${rows.length} 组`, `${rows.length} groups`)}
    </ListFooter>}
  </Stack>
}
