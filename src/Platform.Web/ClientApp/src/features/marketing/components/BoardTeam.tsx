import { Avatar, Group, Progress, Stack, Table, Text, Title } from '@mantine/core'
import { mdiArrowDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useMemo, useState, type ReactNode } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import table from '@Shared/styles/ResponsiveTable.module.css'
import {
  amountColumns, boardMeasure, boardRateText, execution, groupSummary, type AmountKind, type BoardOverview, type Metrics,
} from '../model/board'
import { completionByOwner, groupProgress, type WorkItem } from '../model/completion'
import type { Period } from '../model/plans'
import { BoardStatus } from './BoardCompletion'
import { BoardExecution } from './BoardExecution'
import { BoardAmount, BoardTargets } from './BoardTargets'
import classes from '../Board.module.css'

const pageSize = 20

export function BoardTeam({ data, period, today, completion, work, openTotal, openMember }: {
  data: BoardOverview
  period: Period
  today: string
  completion?: ReactNode
  work?: WorkItem[]
  openTotal: (period: Period, dimension: AmountKind | 'execution', trigger: HTMLButtonElement) => void
  openMember: (id: string, trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const [page, setPage] = useState(1)
  const { kind } = period
  const { others, size, total, sortedBy } = useMemo(() => groupSummary(data, kind), [data, kind])
  const progress = groupProgress(data.members, period, today)
  const activity = useMemo(() => work && completionByOwner(work, data.members, period), [work, data.members, period])
  const weekly = kind === 'week'
  const current = Math.min(page, Math.max(1, Math.ceil(others.length / pageSize)))
  const title = text('团队概览', 'Team overview')
  const members = text('组内成员', 'Group members')
  const executionLabel = text('本周任务', 'Weekly tasks')
  const labels = {
    performance: [text('业绩', 'Sales'), text('业绩达成率', 'Sales rate')],
    grossProfit: [text('实际毛利 / 预估毛利', 'Gross profit / estimate'), text('毛利达成率', 'Profit attainment')],
    opportunities: [text('商机金额', 'Opportunities'), weekly ? text('商机数量', 'Opportunity count') : text('商机达成率', 'Opportunity rate')],
  }
  function memberAmounts(metrics: Metrics) {
    return amountColumns.map((dimension) => {
      const [amount, label] = labels[dimension]
      const rate = boardMeasure(metrics, dimension).rate
      const sorted = dimension === sortedBy
      return [
        <Table.Td key={amount} data-label={amount} ta="right">
          <BoardAmount dimension={dimension} metrics={metrics} />
        </Table.Td>,
        <Table.Td key={label} data-label={label} ta="right" fw={sorted ? 650 : undefined}>
          <div className={classes.memberRate}>
            {sorted && rate !== null && <Progress size={5} flex={1} aria-hidden color="var(--app-measure)"
              bg="var(--app-list-pressed)" value={Math.min(rate, 100)} />}
            <span data-negative={rate !== null && rate < 0}>{weekly && dimension === 'opportunities' ? `${metrics.opportunities.count} / ${metrics.opportunities.goal}`
              : boardRateText(rate)}</span>
          </div>
        </Table.Td>,
      ]
    })
  }

  return <Stack component="section" aria-label={title} gap="lg" className={classes.board} data-period={kind}>
    <section aria-label={text('全组', 'Group total')}>
      <Group gap="md" mb="sm" mih={32}>
        <Title order={2} fz="lg" fw={600}>{text('全组目标', 'Group targets')}</Title>
        {size > 0 && <Group gap="md" className={classes.distribution} aria-label={text('计划进度', 'Plan progress')}>
          <span>{text(`共 ${size} 人`, `${size} members`)}</span>
          <span>{text('计划总数', 'Plans')} <b>{progress.created}</b></span>
          <span>{text('未创建', 'Not created')} <b>{progress.missing}</b></span>
          <span>{text('待制定', 'Not planned')} <b>{progress.pending}</b></span>
          <span>{text('已制定', 'Planned')} <b>{progress.filled}</b></span>
          <span>{text('已复盘', 'Reviewed')} <b>{progress.reviewed}</b></span>
          {progress.active > 0 && <span>{text('执行中', 'Active')} <b>{progress.active}</b></span>}
          {progress.due > 0 && <span>{text('待复盘', 'Review due')} <b>{progress.due}</b></span>}
          {progress.overdue > 0 && <Text span inherit c="red">{text('逾期未复盘', 'Overdue')} {progress.overdue}</Text>}
        </Group>}
      </Group>
      {total ? <BoardTargets period={period} metrics={total} team open={openTotal} />
        : <Empty appearance="compact" className={classes.emptyTargets}
          title={size ? text('暂无已制定的计划', 'No plans set') : text('当前组暂无成员', 'No members in this group')} />}
    </section>
    {total && completion}
    {size > 0 && <Stack gap="sm" miw={0}>
      <Group gap="md"><Title order={2} fz="lg" fw={600}>{members}</Title>
        {activity && total && <Group gap="md" className={classes.distribution}>
          <span data-state="complete">{text('全部完成', 'Fully completed')} <b>{activity.plans.complete}</b></span>
          <span data-state="partial">{text('部分完成', 'Partially completed')} <b>{activity.plans.partial}</b></span>
          <span data-state="unfinished">{text('未完成任何项', 'None completed')} <b>{activity.plans.unfinished}</b></span>
          <span data-state="empty">{text('无工作项', 'No items')} <b>{activity.plans.empty}</b></span>
        </Group>}
        {data.members.some((item) => item.userId === data.personal.userId) && <Text ms="auto" size="sm" c="dimmed">
          {text('汇总计入本人，以下仅列其他成员', 'Totals include you. Only other members appear below.')}
        </Text>}
      </Group>
      {others.length ? <div className={table.wide}>
        <BusinessTable variant="metrics" layout="fixed" horizontalSpacing="xs" aria-label={members}>
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" w="19%">{text('成员', 'Member')}</Table.Th>
            {amountColumns.map((dimension) => labels[dimension].map((label, index) => {
              const sorted = dimension === sortedBy && index === 1
              return <Table.Th key={label} scope="col" ta="right" aria-sort={sorted ? 'descending' : undefined}
                w={index === 0 ? (dimension === 'grossProfit' ? '17%' : undefined) : sorted ? '11%' : '9%'}>
                {label}{sorted && <Icon path={mdiArrowDown} size={0.65} aria-hidden style={{ verticalAlign: 'middle' }} />}
              </Table.Th>
            }))}
            {weekly && <Table.Th scope="col" ta="right" w="12%">{executionLabel}</Table.Th>}
          </Table.Tr></Table.Thead>
          <Table.Tbody>
            {others.slice((current - 1) * pageSize, current * pageSize).map((person) => {
              const { metrics, status } = person[kind]
              const stats = activity?.progress.get(person.userId)
              return <Table.Tr key={person.userId}>
                <Table.Td className={table.full}>
                  <Group wrap="nowrap" gap="sm">
                    <Avatar size={34} radius="xl" aria-hidden>{Array.from(person.name.trim())[0]}</Avatar>
                    <div className={classes.identity}>
                      <Group gap={6}>
                        <TableTrigger onClick={(event) => openMember(person.userId, event.currentTarget)}>{person.name}</TableTrigger>
                        {metrics && <BoardStatus compact plan={person[kind]} period={period} today={today} />}
                      </Group>
                      {metrics && stats && <Text size="xs" c="dimmed" mt={2}>
                        {stats.all ? text(`计划项 ${stats.done}/${stats.all} · 未完成 ${stats.open}`, `Items ${stats.done}/${stats.all} · Open ${stats.open}`)
                          : text('无计划工作项', 'No work items')}
                      </Text>}
                    </div>
                  </Group>
                </Table.Td>
                {metrics ? memberAmounts(metrics) : <Table.Td colSpan={amountColumns.length * 2 + Number(weekly)} ta="center" c="dimmed">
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
