import { Group, SegmentedControl, Stack, Table, Text, Title } from '@mantine/core'
import { mdiArrowDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useMemo, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { AppSelect } from '@Shared/ui/AppSelect'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { amountOf, execution, groupSummary, percent, type AmountKind, type BoardOverview } from '../model/board'
import type { Period, PlanKind } from '../model/plans'
import { BoardExecution } from './BoardExecution'
import { BoardAmounts, PeriodCaption } from './BoardTargets'
import classes from '../Board.module.css'

const pageSize = 20

export function BoardTeam({ data, today, kind, changeKind, changeGroup, openAmount, openMember }: {
  data: BoardOverview
  today: string
  kind: PlanKind
  changeKind: (kind: PlanKind) => void
  changeGroup: (id: string) => void
  openAmount: (period: Period, dimension: AmountKind, trigger: HTMLButtonElement) => void
  openMember: (id: string, trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const { boardAmount } = usePlanLabels()
  const [page, setPage] = useState(1)
  const { others, includesSelf, size, total } = useMemo(() => groupSummary(data, kind), [data, kind])
  const period = data.periods[kind]
  const current = Math.min(page, Math.max(1, Math.ceil(others.length / pageSize)))
  const title = text('团队概览', 'Team overview')
  const executionLabel = text('本周任务进度', 'Weekly task progress')
  const labels = {
    opportunities: [text('商机目标', 'Opportunity target'), text('商机完成', 'Opportunity actual'), text('商机达成率', 'Opportunity rate')],
    performance: [text('业绩目标', 'Sales target'), text('业绩完成', 'Sales actual'), text('业绩达成率', 'Sales rate')],
  }
  const dimensions: AmountKind[] = ['opportunities', 'performance']

  return <Stack component="section" aria-label={title} gap="xs" className={classes.board}>
    <Group gap="sm">
      <Title order={2} fz="lg" fw={600}>{title}</Title>
      {data.groups.length > 1 ? <AppSelect appearance="toolbar" w={220} aria-label={text('查看用户组', 'Select group')}
        data={data.groups.map(({ id, name }) => ({ value: id, label: name }))} value={data.groupId}
        allowDeselect={false} onChange={(id) => { if (id) changeGroup(id) }} />
        : <Text size="sm">{data.groups[0].name}</Text>}
      {size > 0 && <Group ms="auto" gap="md">
        <PeriodCaption period={period} today={today} />
        <SegmentedControl<PlanKind> aria-label={text('团队统计周期', 'Team period')}
          value={kind} onChange={(next) => { setPage(1); changeKind(next) }} data={[
            { value: 'week', label: text('周度', 'Week') }, { value: 'month', label: text('月度', 'Month') },
            { value: 'quarter', label: text('季度', 'Quarter') }, { value: 'year', label: text('年度', 'Year') },
          ]} />
      </Group>}
    </Group>
    {size > 0 && <div className={classes.totals}>
      {total ? <BoardAmounts team period={period} metrics={total} open={openAmount} />
        : <Text className={classes.noSubmissions} size="sm" c="dimmed">{text('暂无填报', 'No submissions')}</Text>}
      <Stack gap={4} className={classes.submissions}>
        <Text size="sm" c="dimmed">{text('计划填报', 'Submissions')}{includesSelf && text('（含本人）', ' (including me)')}</Text>
        <span><span className={classes.completed}>{total?.filled ?? 0}</span>{text(` / ${size} 人`, ` / ${size} members`)}</span>
      </Stack>
    </div>}
    {!others.length ? <Empty appearance="compact" title={size ? text('组内暂无其他成员', 'No other members in this group')
      : text('当前组暂无成员', 'No members in this group')} /> : <>
      <div className={table.wide}>
        <BusinessTable variant="metrics" layout="fixed" horizontalSpacing="xs" aria-label={text('组内成员', 'Group members')}>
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
                  return [boardAmount(amount.goal).label, boardAmount(amount.count).label, rate === null ? '—' : `${rate}%`].map((value, index) =>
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
