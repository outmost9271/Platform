import { Badge, Group, SegmentedControl, Stack, Table, Text, Title } from '@mantine/core'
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
import {
  amountOf, execution, groupSummary, percent, rateText, weeklyOpportunityRates,
  type AmountKind, type BoardOverview, type BoardPerson, type Metrics, type PlanState,
} from '../model/board'
import type { Period, PlanKind } from '../model/plans'
import { BoardExecution } from './BoardExecution'
import { BoardAmounts, PeriodCaption } from './BoardTargets'
import classes from '../Board.module.css'

const pageSize = 20

export function BoardTeam({ data, today, kind, changeKind, changeGroup, openTotal, openMember }: {
  data: BoardOverview
  today: string
  kind: PlanKind
  changeKind: (kind: PlanKind) => void
  changeGroup: (id: string) => void
  openTotal: (period: Period, dimension: AmountKind | 'execution', trigger: HTMLButtonElement) => void
  openMember: (id: string, trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const { boardAmount } = usePlanLabels()
  const [page, setPage] = useState(1)
  const { others, includesSelf, size, total, monthGoal, sortedBy } = useMemo(() => groupSummary(data, kind), [data, kind])
  const weekly = kind === 'week'
  const tasks = weekly && total ? execution(total) : null
  const period = data.periods[kind]
  const current = Math.min(page, Math.max(1, Math.ceil(others.length / pageSize)))
  const title = text('团队概览', 'Team overview')
  const executionLabel = text('本周任务进度', 'Weekly task progress')
  const labels = {
    opportunities: weekly
      ? [text('商机完成', 'Opportunity actual'), text('占月商机目标', 'Share of monthly opportunity target'), text('商机数量达成率', 'Opportunity count rate')]
      : [text('商机目标', 'Opportunity target'), text('商机完成', 'Opportunity actual'), text('商机达成率', 'Opportunity rate')],
    performance: [text('业绩目标', 'Sales target'), text('业绩完成', 'Sales actual'), text('业绩达成率', 'Sales rate')],
  }
  const dimensions: AmountKind[] = ['opportunities', 'performance']
  function noSubmission(plan: PlanState) {
    if (plan.status === 'missing') return text('未创建', 'Not created')
    return plan.closedAt ? text('已完结 · 未填报', 'Closed · Not submitted') : text('待填写', 'Pending')
  }
  function values(dimension: AmountKind, metrics: Metrics, person: BoardPerson) {
    if (weekly && dimension === 'opportunities') {
      const { share, countRate } = weeklyOpportunityRates(metrics.opportunities, person.month.metrics?.opportunities.amountGoal ?? null)
      return [boardAmount(metrics.opportunities.amount).label, share.text, rateText(countRate)]
    }
    const amount = amountOf(metrics[dimension])
    return [boardAmount(amount.goal).label, boardAmount(amount.count).label, rateText(percent(amount, 2))]
  }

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
    {size > 0 && <div className={classes.totals} data-weekly={!!tasks || undefined}>
      {total ? <BoardAmounts team period={period} metrics={total} monthGoal={monthGoal} open={openTotal} />
        : <Text className={classes.noSubmissions} size="sm" c="dimmed">{text('暂无填报', 'No submissions')}</Text>}
      <Stack gap={4} className={classes.submissions}>
        <Text size="sm" c="dimmed">{text('计划填报', 'Submissions')}{includesSelf && text('（含本人）', ' (including me)')}</Text>
        <span><span className={classes.completed}>{total?.filled ?? 0}</span>{text(` / ${size} 人`, ` / ${size} members`)}</span>
      </Stack>
      {tasks && <Stack gap={4} className={classes.teamExecution}>
        <TableTrigger className={classes.drill} aria-label={text('查看全组任务执行率明细', 'View group task details')}
          aria-description={text(`已完成 ${tasks.count} / ${tasks.goal} 项`, `Completed ${tasks.count} of ${tasks.goal} tasks`)}
          onClick={(event) => openTotal(period, 'execution', event.currentTarget)}>
          {executionLabel} · {tasks.count} / {tasks.goal}
        </TableTrigger>
        <BoardExecution compact tasks={tasks} label={text('全组本周任务进度', 'Group task progress this week')} />
      </Stack>}
    </div>}
    {!others.length ? <Empty appearance="compact" title={size ? text('组内暂无其他成员', 'No other members in this group')
      : text('当前组暂无成员', 'No members in this group')} /> : <>
      <div className={table.wide}>
        <BusinessTable variant="metrics" layout="fixed" horizontalSpacing="xs" aria-label={text('组内成员', 'Group members')}>
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" w="17%">{text('成员', 'Member')}</Table.Th>
            {dimensions.map((dimension) => labels[dimension].map((label, index) => {
              const sorted = dimension === sortedBy && index === 2
              return <Table.Th key={label} scope="col" ta="right" aria-sort={sorted ? 'descending' : undefined}>
                {label}{sorted && <Icon path={mdiArrowDown} size={0.65} aria-hidden="true" style={{ verticalAlign: 'middle' }} />}
              </Table.Th>
            }))}
            <Table.Th scope="col" ta="right" w="15%">{executionLabel}</Table.Th>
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
                {metrics ? dimensions.map((dimension) => values(dimension, metrics, person).map((value, index) =>
                  <Table.Td key={labels[dimension][index]} data-label={labels[dimension][index]} ta="right">{value}</Table.Td>
                )) : <Table.Td colSpan={6} ta="center"><Text size="sm" c="dimmed">
                  {noSubmission(person[kind])}
                </Text></Table.Td>}
                <Table.Td data-label={executionLabel} ta="right">
                  {person.week.metrics ? <BoardExecution compact tasks={execution(person.week.metrics)} label={`${person.name} · ${executionLabel}`} />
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
    </>}
  </Stack>
}
