import { Progress, ScrollArea, Stack, Table, Text } from '@mantine/core'
import { Empty } from '@Shared/ui/Empty'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { formatMoney } from '@Shared/utils/currency'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { PlanTabs, usePlanGroups, type Dimension, type PlanSelection } from './PlanGroup'
import { PlanProjectLink, PlanItems } from './PlanItems'
import { planTotals, shareOfGoal, type Plan } from '../model/plans'
import { usePlanLabels } from '../hooks/usePlanLabels'
import classes from '../Plans.module.css'

function Metric({ actual, goal, money, label }: { actual: number; goal: number; money?: boolean; label: string }) {
  const format = money ? formatMoney : String
  return <Stack gap={6} className={classes.metric}>
    <Text size="sm" c="dimmed">{label}</Text>
    <Text size="sm" fw={600}>
      {format(actual)} <Text span inherit c="dimmed" fw={400}>/ {format(goal)}</Text>
    </Text>
    {goal > 0 && <Progress aria-label={label} size={5} value={actual >= goal ? 100 : Math.floor(actual / goal * 1000) / 10} />}
  </Stack>
}

function ActualOpportunities({ plan }: { plan: Plan }) {
  const text = useBilingualText()
  const { opportunities } = usePlanGroups()
  const amount = text('商机金额', 'Opportunity amount')
  const date = text('新建日期', 'Created')
  if (!plan.opportunities.length) return <Empty appearance="compact" mdiPath={opportunities.icon}
    title={text('本期暂无新增商机', 'No new opportunities this period')} />
  return <div className={table.regular}>
    <BusinessTable variant="clickable" layout="fixed" stickyHeader tabularNums aria-label={text('实际商机', 'Actual opportunities')}>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col">{text('项目名称', 'Project')}</Table.Th>
        <Table.Th scope="col" w="26%" ta="right">{amount}</Table.Th>
        <Table.Th scope="col" w={210}>{date}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{plan.opportunities.map((target) => <Table.Tr key={target.id}>
        <Table.Td className={table.full}><PlanProjectLink period={plan} dimension="opportunities" id={target.id} name={target.name} /></Table.Td>
        <Table.Td data-label={amount} ta="right">{formatMoney(target.amount)}</Table.Td>
        <Table.Td data-label={date}>{target.date}</Table.Td>
      </Table.Tr>)}</Table.Tbody>
    </BusinessTable>
  </div>
}

export function PlanProgress({ active, onSelect, plan, parentAmount }: PlanSelection & { plan: Plan; parentAmount: number | null }) {
  const text = useBilingualText()
  const { names, breakdown } = usePlanLabels()
  const totals = planTotals(plan)
  const groups = usePlanGroups()
  const { amount, amountGoal } = totals.opportunities
  const title = text(`${names[plan.kind]}完成情况`, `${names[plan.kind]} progress`)
  const descriptions = {
    opportunities: text('统计周期内新建且由我负责的项目', 'Projects created this period and owned by me'),
    projects: text('阶段按制定计划时记录。本期有项目跟进即计为已跟进。',
      'Stages are recorded when planning. A follow-up this period counts toward progress.'),
    breakthroughs: text('本期「关键人突破」跟进覆盖该项全部联系人后计为完成。',
      'Complete an item by following up with all listed contacts as key contacts this period.'),
  }
  const weekly = plan.kind === 'week'
  const summary = (key: Dimension) => !totals[key].goal && key !== 'opportunities' ? text('未安排', 'Not planned')
    : `${totals[key].count} / ${totals[key].goal}`
  const share = shareOfGoal(amount, parentAmount)
  const opportunities = active === 'opportunities'
  return <div role="group" aria-label={title}>
    <PlanTabs kind={plan.kind} active={active} onSelect={onSelect} caption={text('完成 / 目标', 'Done / Goal')} summaries={{
      opportunities: weekly ? summary('opportunities') : text('已填写', 'Filled'),
      projects: summary('projects'), breakthroughs: summary('breakthroughs'),
    }}>
      <Text size="sm" c="dimmed">{descriptions[active]}</Text>
      <div className={opportunities ? classes.metrics : undefined}>
        {opportunities && !weekly ? <Stack gap={6} className={classes.metric}>
          <Text size="sm" c="dimmed">{text('业绩金额', 'Performance amount')}</Text>
          <Text size="sm" fw={600}>{formatMoney(plan.performanceGoal)}</Text>
        </Stack> : <Metric actual={totals[active].count} goal={totals[active].goal}
          label={opportunities ? text('商机数量（实际 / 计划）', 'Opportunity count (actual / planned)')
            : text(`${groups[active].label}（已完成 / 计划）`, `${groups[active].label} (done / planned)`)} />}
        {opportunities && <Stack gap={4}>
          <Metric actual={amount} goal={amountGoal} money label={weekly ? text('商机金额 / 业绩目标', 'Opportunity amount / Performance goal')
            : text('商机金额（已完成 / 目标）', 'Opportunity amount (actual / goal)')} />
          {weekly ? <Text size="sm" c="dimmed">{text('实际金额占月目标：', 'Share of monthly goal: ')}{share ? `${share}%` : '—'}</Text>
            : plan.kind !== 'year' && <Text size="sm" c="dimmed">
              {text('目标分解：', 'Target breakdown: ')}{breakdown(plan, amountGoal, parentAmount)}
            </Text>}
        </Stack>}
      </div>
      <ScrollArea.Autosize mah="max(12rem, 100dvh - 24rem)" scrollbarSize={5} offsetScrollbars="y">
        <Stack gap="sm">
          {weekly && opportunities && <Text size="sm" fw={600}>{text('计划商机', 'Planned opportunities')}</Text>}
          {(weekly || !opportunities) && <PlanItems dimension={active} work={plan} />}
          {opportunities && <>
            <Text size="sm" fw={600} mt="sm">{text('实际商机', 'Actual opportunities')}</Text>
            <ActualOpportunities plan={plan} />
          </>}
        </Stack>
      </ScrollArea.Autosize>
    </PlanTabs>
  </div>
}
