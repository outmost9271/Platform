import { Group, Stack, Table, Text, Title } from '@mantine/core'
import { mdiArrowDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Fragment, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { amountOf, boardKinds, percent, type Counts, type groupSummary } from '../model/board'
import { BoardExecution } from './BoardExecution'

const pageSize = 20

function attainment(metric: Counts | null) {
  const rate = metric && percent(metric, 2)
  return rate === null ? '—' : `${rate}%`
}

export function BoardTeam({ summary, expanded, openMember }: {
  summary: ReturnType<typeof groupSummary>; expanded: boolean
  openMember: (id: string, trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const { money } = usePlanLabels()
  const [page, setPage] = useState(1)
  const { others, includesSelf, size } = summary
  const current = Math.min(page, Math.max(1, Math.ceil(others.length / pageSize)))
  const title = text('组内成员', 'Group members')
  const executionLabel = text('任务执行率', 'Task execution')
  const labels = {
    month: [text('月度商机金额', 'Monthly amount'), text('月达成率', 'Monthly rate')],
    week: [text('周度商机金额', 'Weekly amount'), text('周达成率', 'Weekly rate')],
    quarter: [text('季度商机金额', 'Quarterly amount'), text('季达成率', 'Quarterly rate')],
    year: [text('年度商机金额', 'Annual amount'), text('年达成率', 'Annual rate')],
  }
  const kinds = boardKinds(expanded)

  return <Stack gap="xs" miw={0}>
    <Group gap="sm">
      <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
      <Text size="sm" c="dimmed">{text(`共 ${size} 人`, `${size} members`)}
        {includesSelf && text('（含本人）', ' (including me)')}</Text>
      {others.length > 0 && <Text size="sm" c="dimmed" ms="auto">{text('商机金额：已完成 / 目标', 'Amounts: completed / target')}</Text>}
    </Group>
    {!others.length ? <Empty appearance="compact" title={size ? text('组内暂无其他成员', 'No other members in this group')
      : text('当前组暂无成员', 'No members in this group')} /> : <>
      <div className={table.wide}>
        <BusinessTable variant="metrics" layout="fixed" fz="md" horizontalSpacing={expanded ? 6 : 'md'} aria-label={title}>
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" w={expanded ? '13.5%' : '21%'}>{text('成员', 'Member')}</Table.Th>
            {kinds.map((kind) => <Fragment key={kind}>
              <Table.Th scope="col" ta="right">{labels[kind][0]}</Table.Th>
              <Table.Th scope="col" ta="right" w={expanded ? '8%' : '12%'} aria-sort={kind === 'month' ? 'descending' : undefined}>
                {labels[kind][1]}{kind === 'month' && <Icon path={mdiArrowDown} size={0.65} aria-hidden="true" style={{ verticalAlign: 'middle' }} />}
              </Table.Th>
            </Fragment>)}
            <Table.Th scope="col" ta="right" w={expanded ? '11%' : '14%'}>{executionLabel}</Table.Th>
          </Table.Tr></Table.Thead>
          <Table.Tbody>
            {others.slice((current - 1) * pageSize, current * pageSize).map((person) => <Table.Tr key={person.userId}>
              <Table.Td className={table.full}>
                <TableTrigger onClick={(event) => openMember(person.userId, event.currentTarget)}>{person.name}</TableTrigger>
              </Table.Td>
              {kinds.map((kind) => {
                const { metrics, status } = person[kind]
                const amount = metrics && amountOf(metrics.opportunities)
                return <Fragment key={kind}>
                  <Table.Td data-label={labels[kind][0]} ta="right">
                    {amount ? <span>{money(amount.count)} <Text span inherit display="inline-block" c="dimmed">/ {money(amount.goal)}</Text></span>
                      : <Text size="sm" c="dimmed">{status === 'pending' ? text('待填写', 'Pending') : text('未创建', 'Not created')}</Text>}
                  </Table.Td>
                  <Table.Td data-label={labels[kind][1]} ta="right">{attainment(amount)}</Table.Td>
                </Fragment>
              })}
              <Table.Td data-label={executionLabel} ta="right">
                {person.week.metrics ? <BoardExecution compact metrics={person.week.metrics} label={`${person.name} · ${executionLabel}`} /> : '—'}
              </Table.Td>
            </Table.Tr>)}
          </Table.Tbody>
        </BusinessTable>
      </div>
      {others.length > pageSize && <ListFooter page={current} pageSize={pageSize} total={others.length} onPageChange={setPage}>
        {text(`其他成员 ${others.length} 人`, `${others.length} other members`)}
      </ListFooter>}
    </>}
  </Stack>
}
