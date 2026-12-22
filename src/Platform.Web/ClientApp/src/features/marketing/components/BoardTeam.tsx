import { Badge, Group, Stack, Table, Title } from '@mantine/core'
import { mdiArrowDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useMemo, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import table from '@Shared/styles/ResponsiveTable.module.css'
import {
  boardMeasure, boardRateText, execution, groupSummary, type AmountKind, type BoardOverview, type Metrics,
} from '../model/board'
import type { Period } from '../model/plans'
import { BoardExecution } from './BoardExecution'
import { amountColumns, BoardAmount, BoardTargets } from './BoardTargets'
import classes from '../Board.module.css'

const pageSize = 20

export function BoardTeam({ data, period, openTotal, openMember }: {
  data: BoardOverview
  period: Period
  openTotal: (period: Period, dimension: AmountKind | 'execution', trigger: HTMLButtonElement) => void
  openMember: (id: string, trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const [page, setPage] = useState(1)
  const { kind } = period
  const { others, size, total, sortedBy } = useMemo(() => groupSummary(data, kind), [data, kind])
  const weekly = kind === 'week'
  const current = Math.min(page, Math.max(1, Math.ceil(others.length / pageSize)))
  const title = text('团队概览', 'Team overview')
  const members = text('组内成员', 'Group members')
  const executionLabel = text('本周任务', 'Weekly tasks')
  const labels = {
    performance: [text('业绩', 'Sales'), text('业绩达成率', 'Sales rate')],
    opportunities: [text('商机金额', 'Opportunities'), weekly ? text('商机数量', 'Opportunity count') : text('商机达成率', 'Opportunity rate')],
  }
  function memberAmounts(metrics: Metrics) {
    return amountColumns.map((dimension) => {
      const [amount, label] = labels[dimension]
      return [
        <Table.Td key={amount} data-label={amount} ta="right">
          <BoardAmount dimension={dimension} metrics={metrics} />
        </Table.Td>,
        <Table.Td key={label} data-label={label} ta="right" fw={dimension === sortedBy ? 600 : undefined}>
          {weekly && dimension === 'opportunities' ? `${metrics.opportunities.count} / ${metrics.opportunities.goal}`
            : boardRateText(boardMeasure(metrics, dimension).rate)}
        </Table.Td>,
      ]
    })
  }

  return <Stack component="section" aria-label={title} gap="xl" className={classes.board} data-period={kind}>
    <section aria-label={text('全组', 'Group total')}>
      <Title order={2} fz="lg" fw={600} mb="sm" lh="2rem">{text('全组目标', 'Group targets')}</Title>
      {total ? <BoardTargets period={period} metrics={total} team open={openTotal} />
        : <Empty appearance="compact" title={size ? text('暂无已制定的计划', 'No plans set') : text('当前组暂无成员', 'No members in this group')} />}
    </section>
    {size > 0 && <Stack gap="sm" miw={0}>
      <Title order={2} fz="lg" fw={600}>{members}</Title>
      {others.length ? <div className={table.wide}>
        <BusinessTable variant="metrics" layout="fixed" aria-label={members}>
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" w="18%">{text('成员', 'Member')}</Table.Th>
            {amountColumns.map((dimension) => labels[dimension].map((label, index) => {
              const sorted = dimension === sortedBy && index === 1
              return <Table.Th key={label} scope="col" ta="right" aria-sort={sorted ? 'descending' : undefined}
                w={index === 0 ? undefined : '9rem'}>
                {label}{sorted && <Icon path={mdiArrowDown} size={0.65} aria-hidden style={{ verticalAlign: 'middle' }} />}
              </Table.Th>
            }))}
            {weekly && <Table.Th scope="col" ta="right" w="18%">{executionLabel}</Table.Th>}
          </Table.Tr></Table.Thead>
          <Table.Tbody>
            {others.slice((current - 1) * pageSize, current * pageSize).map((person) => {
              const { metrics, reviewedAt, status } = person[kind]
              return <Table.Tr key={person.userId}>
                <Table.Td className={table.full}>
                  <Group gap="xs">
                    <TableTrigger onClick={(event) => openMember(person.userId, event.currentTarget)}>{person.name}</TableTrigger>
                    {metrics && reviewedAt != null && <Badge variant="light" color="teal">{text('已复盘', 'Reviewed')}</Badge>}
                  </Group>
                </Table.Td>
                {metrics ? memberAmounts(metrics) : <Table.Td colSpan={weekly ? 5 : 4} ta="center" c="dimmed">
                  {status === 'missing' ? text('未创建', 'Not created') : text('未制定', 'Not planned')}
                </Table.Td>}
                {weekly && metrics && <Table.Td data-label={executionLabel} ta="right">
                  <BoardExecution tasks={execution(metrics)} label={`${person.name} · ${text('本周任务进度', 'Weekly task progress')}`} />
                </Table.Td>}
              </Table.Tr>
            })}
          </Table.Tbody>
        </BusinessTable>
      </div> : <Empty appearance="compact" title={text('组内暂无其他成员', 'No other members in this group')} />}
      {others.length > pageSize && <ListFooter page={current} pageSize={pageSize} total={others.length} onPageChange={setPage}>
        {text(`其他成员 ${others.length} 人`, `${others.length} other members`)}
      </ListFooter>}
    </Stack>}
  </Stack>
}
