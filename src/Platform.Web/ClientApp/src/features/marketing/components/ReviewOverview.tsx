import { Accordion, Alert, Badge, Group, Progress, ScrollArea, SegmentedControl, Stack, Table, Text } from '@mantine/core'
import { useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { formatMoney } from '@Shared/utils/currency'
import { formatDateTime } from '@Shared/utils/businessDate'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { percent } from '../model/board'
import { monthlyShare, needsInput, sumOpportunityAmounts } from '../model/plans'
import { projectCheck, type Evidence, type ReviewInput, type reviewStatus } from '../model/review'
import { PlanProjectLink } from './PlanItems'

type Metric = { name: string; actual: number; goal: number | null; hint?: string; manual?: boolean; money?: boolean }

function Sources({ data, claimed }: { data: Evidence; claimed: Set<string> }) {
  const text = useBilingualText()
  const { periodLabel } = usePlanLabels()
  const week = data.plan.kind === 'week'
  const [source, setSource] = useState(week ? 'deals' : 'children')
  const children = source === 'children'
  const open = data.children.filter((item) => !item.closedAt).length
  const deals = source === 'deals'
  const rows = deals ? data.deals : data.wins
  const options = [
    ...week ? [] : [{ value: 'children', label: text('下级计划', 'Subperiods') + ` ${data.children.length}` }],
    { value: 'deals', label: text('新增项目', 'New projects') + ` ${data.deals.length}` },
    { value: 'wins', label: text('赢单项目', 'Wins') + ` ${data.wins.length}` },
  ]
  return <Stack gap="sm" mt="xs">
    <Group justify="space-between">
      <SegmentedControl size="sm" value={source} onChange={setSource} data={options} />
      {children ? <Text size="sm" c="dimmed">{text(`${open} 份尚未完结，不影响本期完结`, `${open} still open. Closing is independent.`)}</Text>
        : <Text size="sm" c="dimmed">{deals ? text('按建档日期和负责人统计', 'By creation date and owner')
          : text('按完结日期及最终审批含税金额统计', 'By closing date and approved tax-inclusive quote')}</Text>}
    </Group>
    {!(children ? data.children : rows).length ? <Text c="dimmed" size="sm" py="md">{text('本期暂无对应记录', 'No records for this period')}</Text>
      : <ScrollArea.Autosize mah="max(12rem, 100dvh - 36rem)" offsetScrollbars="y" scrollbarSize={5}>
        {children ? <BusinessTable layout="fixed" stickyHeader tabularNums>
          <Table.Thead><Table.Tr><Table.Th w="34%">{text('计划周期', 'Period')}</Table.Th><Table.Th>{text('状态', 'Status')}</Table.Th>
            <Table.Th ta="right">{text('商机完成', 'Opportunities')}</Table.Th><Table.Th ta="right">{text('业绩完成', 'Sales')}</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>{data.children.map((row) => <Table.Tr key={row.start}>
            <Table.Td>{periodLabel(row)}</Table.Td><Table.Td>{row.closedAt ? row.filled ? text('已完结', 'Closed') : text('未填报完结', 'Closed unfilled')
              : row.filled ? text('未完结', 'Open') : text('待填写', 'Not filled')}</Table.Td>
            <Table.Td ta="right">{row.completedAmount === null ? '—' : formatMoney(row.completedAmount)}</Table.Td>
            <Table.Td ta="right">{row.completedPerformance === null ? '—' : formatMoney(row.completedPerformance)}</Table.Td>
          </Table.Tr>)}</Table.Tbody>
        </BusinessTable> : <BusinessTable layout="fixed" variant="clickable" stickyHeader tabularNums>
          <Table.Thead><Table.Tr><Table.Th>{text('项目名称', 'Project')}</Table.Th>
            {deals && <Table.Th w="28%">{text('所属客户', 'Customer')}</Table.Th>}
            <Table.Th w={130}>{deals ? text('新建日期', 'Created') : text('完结日期', 'Closed')}</Table.Th>
            <Table.Th w="22%" ta="right">{deals ? text('商机金额', 'Amount') : text('含税报价', 'Approved quote')}</Table.Th>
          </Table.Tr></Table.Thead>
          <Table.Tbody>{rows.map((item, i) => <Table.Tr key={item.id}>
            <Table.Td><PlanProjectLink period={data.plan} dimension="opportunities" id={item.id} name={item.name} />
              {week && deals && !claimed.has(item.id) && <Badge ml="xs" variant="light" color="gray">{text('计划外', 'Unplanned')}</Badge>}
            </Table.Td>{deals && <Table.Td>{data.deals[i].customerName}</Table.Td>}
            <Table.Td>{item.date}</Table.Td><Table.Td ta="right">{formatMoney(item.amount)}</Table.Td>
          </Table.Tr>)}</Table.Tbody>
        </BusinessTable>}
      </ScrollArea.Autosize>}
  </Stack>
}

export function ReviewOverview({ data, status, input, live }: {
  data: Evidence; status: ReturnType<typeof reviewStatus>; input: ReviewInput; live: Evidence | null
}) {
  const text = useBilingualText()
  const { plan } = data
  if (needsInput(plan)) return <Alert color="orange" title={text('本周未填报', 'No plan submitted')}>
    {text('只归档未填报原因及改进措施，不计作已填报，也不把缺失的目标当作零。',
      'Explain the missing submission. The week stays unfilled and no zero targets are reported.')}
  </Alert>
  const weekly = plan.kind === 'week'
  const rows = (source: Evidence): Metric[] => {
    const amount = sumOpportunityAmounts(source.deals)
    const count = plan.opportunityCount
    const followed = source.projects.filter((p) => p.followUps).length
    const achieved = input.decisions.filter((item) => item.kind === 'breakthroughs' && item.outcome === 'achieved').length
    return [
      { name: text('业绩金额', 'Sales'), actual: source.plan.completedPerformance ?? 0, goal: plan.performanceGoal, money: true },
      { name: text('商机金额', 'Opportunities'), actual: amount, goal: weekly ? null : plan.opportunityAmount, money: true,
        hint: weekly ? text('占月目标 ', 'Of month: ') + monthlyShare(amount, source.parentAmount).text : '' },
      ...weekly ? [
        { name: text('新增商机数量', 'New projects'), actual: source.deals.length, goal: count },
        { name: text('原计划商机落实', 'Matched items'), actual: status.matched, goal: count,
          hint: text(`计划外 ${source.deals.length - status.claimed.size} 个`, `${source.deals.length - status.claimed.size} unplanned`), manual: true },
      ] : [],
      { name: text('项目阶段达成', 'Target stage'), actual: source.projects.filter((_, i) => projectCheck(source, i).reached).length,
        goal: plan.projects.length, hint: text(`已跟进 ${followed} 项`, `${followed} followed up`) },
      { name: text('关键人全部覆盖', 'Full coverage'), actual: source.contacts.filter((list) => list.every((c) => c.followUps)).length,
        goal: plan.breakthroughs.length, hint: text(`确认突破 ${achieved} 项`, `${achieved} achieved`) },
    ]
  }
  const current = live && rows(live)
  const metrics = rows(data)
  const differs = current && metrics.some((item, i) => !item.manual && current[i].actual !== item.actual)
  const changed = live && [
    [data.deals, live.deals, text('商机', 'Opportunities')], [data.wins, live.wins, text('赢单', 'Wins')],
    [data.projects, live.projects, text('项目进展', 'Progress')], [data.contacts, live.contacts, text('关键人跟进', 'Contact activity')],
    [data.parentAmount, live.parentAmount, text('上级目标', 'Parent target')],
  ].flatMap(([before, after, label]) => JSON.stringify(before) === JSON.stringify(after) ? [] : [label]).join('、')
  return <Stack gap="sm">
    <Group justify="space-between" align="baseline">
      <Text fw={600}>{text('目标达成情况', 'Target attainment')}</Text>
      <Text size="sm" c="dimmed">{weekly ? text('新增数量与原计划落实分别核算', 'Volume and matching are independent')
        : text('按完整周期统计，不累加下级计划', 'Measured across the entire period, not summed from subperiods')}</Text>
    </Group>
    {changed && <Alert color="orange">{text(`完结后有变化：${changed}。`, `Changed since closing: ${changed}. `)}
      {differs ? text('下表保留归档值，另列当前实绩。', 'Live values are shown next to the archive.')
        : text('汇总金额和数量未变，以下保留归档明细。', 'Totals are unchanged. Details below are archived.')}</Alert>}
    <BusinessTable variant="metrics" layout="fixed" tabularNums horizontalSpacing="sm" aria-label={text('目标达成情况', 'Target attainment')}>
      <Table.Thead><Table.Tr><Table.Th w="20%">{text('指标', 'Metric')}</Table.Th>
        <Table.Th ta="right">{text('目标', 'Target')}</Table.Th><Table.Th ta="right">{text('实际', 'Actual')}</Table.Th>
        {differs && <Table.Th ta="right">{text('当前', 'Live')}</Table.Th>}
        <Table.Th ta="right">{text('差额', 'Delta')}</Table.Th><Table.Th w="22%" ta="right">{text('达成率', 'Attainment')}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{metrics.map((item, i) => {
        const { actual, goal } = item
        const format = item.money ? formatMoney : String
        const rate = goal ? percent({ count: actual, goal }, 2) : null
        const difference = goal === null ? 0 : actual - goal
        return <Table.Tr key={item.name}>
          <Table.Td>{item.name}{item.hint && <Text size="xs" c="dimmed">{item.hint}</Text>}</Table.Td>
          <Table.Td ta="right">{goal === null ? '—' : format(goal)}</Table.Td>
          <Table.Td ta="right" fw={600}>{format(actual)}</Table.Td>
          {differs && <Table.Td ta="right">{item.manual ? '—' : format(current[i].actual)}</Table.Td>}
          <Table.Td ta="right" c={difference < 0 ? 'orange' : undefined}>{goal === null ? '—' : `${difference > 0 ? '+' : ''}${format(difference)}`}</Table.Td>
          <Table.Td ta="right">{rate === null ? '—' : <Group gap="sm" wrap="nowrap">
            <Progress flex={1} aria-label={item.name} size={6} value={Math.min(rate, 100)} />
            <Text size="sm" miw={62}>{rate}%</Text>
          </Group>}</Table.Td>
        </Table.Tr>
      })}</Table.Tbody>
    </BusinessTable>
    {!!data.revisions?.length && <Accordion variant="default">
      <Accordion.Item value="history">
        <Accordion.Control>{text(`目标调整记录（${data.revisions.length}）`, `Previous targets (${data.revisions.length})`)}</Accordion.Control>
        <Accordion.Panel><Stack gap="md">{data.revisions.map((revision) => <Stack key={revision.version} gap={4}>
          <Text size="sm" fw={600}>{text('调整前', 'Before change')} · {formatDateTime(revision.changedAt)} · {text('业绩', 'Sales')} {formatMoney(revision.performanceGoal)}
            {!weekly && ` · ${text('商机', 'Opportunities')} ${formatMoney(revision.opportunityAmount)}`}</Text>
          {[...revision.opportunities, ...revision.projects, ...revision.breakthroughs].map((line, i) => <Text key={i} size="sm">{line}</Text>)}
        </Stack>)}</Stack></Accordion.Panel>
      </Accordion.Item>
    </Accordion>}
    <Sources data={data} claimed={status.claimed} />
  </Stack>
}
