import { Group, SegmentedControl, Stack, Table, Text, Title } from '@mantine/core'
import { mdiArrowDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { amountOf, execution, percent, type AmountKind, type groupSummary } from '../model/board'
import type { PlanKind } from '../model/plans'
import { BoardExecution } from './BoardExecution'

const pageSize = 20

export function BoardTeam({ summary, kind, changeKind, openMember }: {
  summary: ReturnType<typeof groupSummary>
  kind: PlanKind
  changeKind: (kind: PlanKind) => void
  openMember: (id: string, trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const { money } = usePlanLabels()
  const [page, setPage] = useState(1)
  const { others, includesSelf, size } = summary
  const current = Math.min(page, Math.max(1, Math.ceil(others.length / pageSize)))
  const title = text('组内成员', 'Group members')
  const executionLabel = text('本周任务进度', 'Weekly task progress')
  const labels = {
    opportunities: [text('商机目标', 'Opportunity target'), text('商机完成', 'Opportunity actual'), text('商机达成率', 'Opportunity rate')],
    performance: [text('业绩目标', 'Sales target'), text('业绩完成', 'Sales actual'), text('业绩达成率', 'Sales rate')],
  }
  const dimensions: AmountKind[] = ['opportunities', 'performance']

  return <Stack gap="xs" miw={0}>
    <Group gap="sm">
      <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
      <Text size="sm" c="dimmed">{text(`共 ${size} 人`, `${size} members`)}
        {includesSelf && text('（含本人）', ' (including me)')}</Text>
      {others.length > 0 && <SegmentedControl<PlanKind> ms="auto" aria-label={text('成员统计周期', 'Member period')}
        value={kind} onChange={(next) => { setPage(1); changeKind(next) }} data={[
          { value: 'week', label: text('周度', 'Week') }, { value: 'month', label: text('月度', 'Month') },
          { value: 'quarter', label: text('季度', 'Quarter') }, { value: 'year', label: text('年度', 'Year') },
        ]} />}
    </Group>
    {!others.length ? <Empty appearance="compact" title={size ? text('组内暂无其他成员', 'No other members in this group')
      : text('当前组暂无成员', 'No members in this group')} /> : <>
      <div className={table.wide}>
        <BusinessTable variant="metrics" layout="fixed" fz="md" horizontalSpacing="xs" aria-label={title}>
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" w="17%">{text('成员', 'Member')}</Table.Th>
            {dimensions.map((dimension) => labels[dimension].map((label, index) => {
              const sorted = dimension === 'opportunities' && index === 2
              return <Table.Th key={label} scope="col" ta="right" aria-sort={sorted ? 'descending' : undefined}>
                {label}{sorted && <Icon path={mdiArrowDown} size={0.65} aria-hidden="true" style={{ verticalAlign: 'middle' }} />}
              </Table.Th>
            }))}
            <Table.Th scope="col" ta="right" w="15%">{executionLabel}</Table.Th>
          </Table.Tr></Table.Thead>
          <Table.Tbody>
            {others.slice((current - 1) * pageSize, current * pageSize).map((person) => {
              const { metrics, status } = person[kind]
              return <Table.Tr key={person.userId}>
                <Table.Td className={table.full}>
                  <TableTrigger onClick={(event) => openMember(person.userId, event.currentTarget)}>{person.name}</TableTrigger>
                </Table.Td>
                {metrics ? dimensions.map((dimension) => {
                  const amount = amountOf(metrics[dimension])
                  const rate = percent(amount, 2)
                  return [money(amount.goal), money(amount.count), rate === null ? '—' : `${rate}%`].map((value, index) =>
                    <Table.Td key={labels[dimension][index]} data-label={labels[dimension][index]} ta="right">{value}</Table.Td>)
                }) : <Table.Td colSpan={6} ta="center"><Text size="sm" c="dimmed">
                  {status === 'pending' ? text('待填写', 'Pending') : text('未创建', 'Not created')}
                </Text></Table.Td>}
                <Table.Td data-label={executionLabel} ta="right">
                  {person.week.metrics ? <BoardExecution compact tasks={execution(person.week.metrics)} label={`${person.name} · ${executionLabel}`} /> : '—'}
                </Table.Td>
              </Table.Tr>
            })}
          </Table.Tbody>
        </BusinessTable>
      </div>
      {others.length > pageSize && <ListFooter page={current} pageSize={pageSize} total={others.length} onPageChange={setPage}>
        {text(`其他成员 ${others.length} 人`, `${others.length} other members`)}
      </ListFooter>}
    </>}
  </Stack>
}
