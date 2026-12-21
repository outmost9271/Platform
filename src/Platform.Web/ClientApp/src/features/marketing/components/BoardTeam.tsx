import { Badge, Group, SegmentedControl, Stack, Table, Title } from '@mantine/core'
import { mdiArrowDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useMemo, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { AppSelect } from '@Shared/ui/AppSelect'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import table from '@Shared/styles/ResponsiveTable.module.css'
import {
  boardMeasure, execution, groupSummary, rateText, type AmountKind, type BoardOverview, type Metrics, type PlanState,
} from '../model/board'
import type { Period, PlanKind } from '../model/plans'
import { BoardExecution } from './BoardExecution'
import { amountColumns, BoardAmount } from './BoardTargets'
import classes from '../Board.module.css'

const pageSize = 20

export function BoardTeam({ data, kind, changeKind, changeGroup, openTotal, openMember }: {
  data: BoardOverview
  kind: PlanKind
  changeKind: (kind: PlanKind) => void
  changeGroup: (id: string) => void
  openTotal: (period: Period, dimension: AmountKind | 'execution', trigger: HTMLButtonElement) => void
  openMember: (id: string, trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const [page, setPage] = useState(1)
  const { others, size, total, sortedBy, weeklyTasks } = useMemo(() => groupSummary(data, kind), [data, kind])
  const weekly = kind === 'week'
  const period = data.periods[kind]
  const current = Math.min(page, Math.max(1, Math.ceil(others.length / pageSize)))
  const title = text('团队概览', 'Team overview')
  const summaryTitle = text('全组', 'Group total')
  const executionLabel = text('本周任务', 'Weekly tasks')
  const labels = {
    performance: [text('业绩', 'Sales'), text('业绩达成率', 'Sales rate')],
    opportunities: [text('商机金额', 'Opportunities'), weekly ? text('商机数量', 'Opportunity count') : text('商机达成率', 'Opportunity rate')],
  }
  function noSubmission(plan: PlanState) {
    if (plan.status === 'missing') return text('未创建', 'Not created')
    return plan.closedAt ? text('已完结 · 未填报', 'Closed · Not submitted') : text('待填写', 'Pending')
  }
  function comparison(metrics: Metrics, dimension: AmountKind) {
    return weekly && dimension === 'opportunities' ? `${metrics.opportunities.count} / ${metrics.opportunities.goal}`
      : rateText(boardMeasure(metrics, kind, dimension).rate)
  }
  function memberAmounts(metrics: Metrics) {
    return amountColumns.map((dimension) => {
      const [amount, label] = labels[dimension]
      return [
        <Table.Td key={amount} data-label={amount} ta="right">
          <BoardAmount period={period} dimension={dimension} metrics={metrics} />
        </Table.Td>,
        <Table.Td key={label} data-label={label} ta="right" fw={dimension === sortedBy ? 600 : undefined}>
          {comparison(metrics, dimension)}
        </Table.Td>,
      ]
    })
  }

  const members = others.length ? <Stack gap="xs" miw={0}>
    <div className={table.wide}>
      <BusinessTable variant="metrics" layout="fixed" horizontalSpacing="xs" aria-label={text('组内成员', 'Group members')}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w="17%">{text('成员', 'Member')}</Table.Th>
          {amountColumns.map((dimension) => labels[dimension].map((label, index) => {
            const sorted = dimension === sortedBy && index === 1
            return <Table.Th key={label} scope="col" ta="right" aria-sort={sorted ? 'descending' : undefined}
              w={index === 0 ? undefined : '7rem'}>
              {label}{sorted && <Icon path={mdiArrowDown} size={0.65} aria-hidden style={{ verticalAlign: 'middle' }} />}
            </Table.Th>
          }))}
          <Table.Th scope="col" ta="right" w="17%">{executionLabel}</Table.Th>
        </Table.Tr></Table.Thead>
        <Table.Tbody>
          {others.slice((current - 1) * pageSize, current * pageSize).map((person) => {
            const { metrics, closedAt } = person[kind]
            return <Table.Tr key={person.userId}>
              <Table.Td className={table.full}>
                <Group gap="xs">
                  <TableTrigger onClick={(event) => openMember(person.userId, event.currentTarget)}>{person.name}</TableTrigger>
                  {metrics && closedAt && <Badge variant="light" color="teal">{text('已完结', 'Closed')}</Badge>}
                </Group>
              </Table.Td>
              {metrics ? memberAmounts(metrics) : <Table.Td colSpan={4} ta="center" c="dimmed">{noSubmission(person[kind])}</Table.Td>}
              <Table.Td data-label={executionLabel} ta="right">
                {person.week.metrics ? <BoardExecution tasks={execution(person.week.metrics)} label={`${person.name} · ${text('本周任务进度', 'Weekly task progress')}`} />
                  : weekly ? '—' : noSubmission(person.week)}
              </Table.Td>
            </Table.Tr>
          })}
        </Table.Tbody>
      </BusinessTable>
    </div>
    {others.length > pageSize && <ListFooter page={current} pageSize={pageSize} total={others.length} onPageChange={setPage}>
      {text(`其他成员 ${others.length} 人`, `${others.length} other members`)}
    </ListFooter>}
  </Stack> : <Empty appearance="compact" title={size ? text('组内暂无其他成员', 'No other members in this group')
    : text('当前组暂无成员', 'No members in this group')} />

  return <Stack component="section" aria-label={title} gap="sm" className={classes.board}>
    <Group gap="sm">
      <Title order={2} fz="lg" fw={600}>{title}</Title>
      {data.groups.length > 1 ? <AppSelect appearance="toolbar" w={200} aria-label={text('查看用户组', 'Select group')}
        data={data.groups.map(({ id, name }) => ({ value: id, label: name }))} value={data.groupId}
        allowDeselect={false} onChange={(id) => { if (id) changeGroup(id) }} />
        : <span>{data.groups[0].name}</span>}
      {size > 0 && <SegmentedControl<PlanKind> ms="auto" aria-label={text('团队统计周期', 'Team period')}
        value={kind} onChange={(next) => { setPage(1); changeKind(next) }} data={[
          { value: 'week', label: text('周度', 'Week') }, { value: 'month', label: text('月度', 'Month') },
          { value: 'quarter', label: text('季度', 'Quarter') }, { value: 'year', label: text('年度', 'Year') },
        ]} />}
    </Group>
    {size ? <div className={classes.teamLayout}>
      <section aria-label={summaryTitle} className={classes.summary}>
        <BusinessTable variant="metrics" layout="fixed" horizontalSpacing="xs" verticalSpacing="xs" aria-label={summaryTitle}>
          <colgroup><col style={{ width: '5rem' }} /><col /><col style={{ width: '5.25rem' }} /></colgroup>
          <Table.Thead><Table.Tr>
            <Table.Th scope="colgroup" colSpan={3}><Title order={3} fz="sm" fw={600} lh="inherit">{summaryTitle}</Title></Table.Th>
          </Table.Tr></Table.Thead>
          <Table.Tbody>
            {total ? amountColumns.map((dimension) => {
              const hasRate = !weekly || dimension !== 'opportunities'
              return <Table.Tr key={dimension}>
                <Table.Th scope="row">{labels[dimension][0]}</Table.Th>
                <Table.Td colSpan={hasRate ? 1 : 2} ta="right">
                  <BoardAmount period={period} dimension={dimension} metrics={total} team open={openTotal} />
                </Table.Td>
                {hasRate && <Table.Td ta="right">{comparison(total, dimension)}</Table.Td>}
              </Table.Tr>
            }) : <Table.Tr><Table.Td colSpan={3}>{text('暂无填报', 'No submissions')}</Table.Td></Table.Tr>}
            {weekly && total && <Table.Tr>
              <Table.Th scope="row">{labels.opportunities[1]}</Table.Th>
              <Table.Td colSpan={2} ta="right"><span className={classes.pair}>{comparison(total, 'opportunities')}</span></Table.Td>
            </Table.Tr>}
            <Table.Tr>
              <Table.Th scope="row">{executionLabel}</Table.Th>
              <Table.Td colSpan={2} ta="right">
                {weeklyTasks ? <BoardExecution tasks={weeklyTasks} label={text('全组本周任务进度', 'Group task progress this week')}
                  open={(trigger) => openTotal(data.periods.week, 'execution', trigger)} /> : '—'}
              </Table.Td>
            </Table.Tr>
          </Table.Tbody>
        </BusinessTable>
      </section>
      {members}
    </div> : members}
  </Stack>
}
