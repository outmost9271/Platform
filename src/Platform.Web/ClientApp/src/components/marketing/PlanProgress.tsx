import { Anchor, Badge, Checkbox, Progress, ScrollArea, Stack, Table, Text } from '@mantine/core'
import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import { Empty } from '@Components/Empty'
import { useMarketText } from '@Components/projects/market'
import { formatMoney } from '@Components/projects/projectApi'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import table from '@Styles/ResponsiveTable.module.css'
import { dimensions, PlanGroup, PlanTabs, usePlanGroups, type Dimension, type PlanSelection } from './PlanGroup'
import { planTotals, type Plan } from './plans'
import classes from './Plans.module.css'

type ProgressProps = { plan: Plan; canUseChannels: boolean }
type Tasks = { onToggle: (index: number) => void; busy: boolean }

function Metric({ actual, goal, money, label }: { actual: number; goal: number; money?: boolean; label: string }) {
  const format = money ? formatMoney : String
  return <Stack gap={6} className={classes.metric}>
    <Text size="sm" fw={600}>
      {format(actual)} <Text span inherit c="dimmed" fw={400}>/ {format(goal)}</Text>
    </Text>
    {goal > 0 && <Progress aria-label={label} size={5} value={actual >= goal ? 100 : Math.floor(actual / goal * 1000) / 10} />}
  </Stack>
}

function useProgress({ plan, canUseChannels }: ProgressProps) {
  const text = useMarketText()
  const totals = planTotals(plan)
  const groups = usePlanGroups()
  const count = text('数量（已完成 / 目标）', 'Count (actual / goal)')
  const amount = text('金额（已完成 / 目标）', 'Amount (actual / goal)')
  const title = plan.kind === 'week' ? text('周计划完成情况', 'Weekly progress') : text('月计划完成情况', 'Monthly progress')
  function status(dimension: Dimension) {
    if (dimension === 'channels' && !canUseChannels) return text('无渠道权限', 'No channel access')
    if (!totals[dimension].goal && dimension !== 'opportunities') return text('未安排', 'Not planned')
  }
  function metrics(dimension: Dimension) {
    const metric = totals[dimension]
    const { label } = groups[dimension]
    return {
      quantity: <Metric actual={metric.count} goal={metric.goal} label={`${label} · ${count}`} />,
      money: 'amount' in metric && <Metric money actual={metric.amount} goal={metric.amountGoal} label={`${label} · ${amount}`} />,
    }
  }
  return { totals, groups, count, amount, title, status, metrics }
}

/** The board compares all four totals without the detail navigation. */
export function PlanOverview(props: ProgressProps) {
  const text = useMarketText()
  const { groups, title, count, amount, status, metrics } = useProgress(props)
  return <div className={classes.overview}>
    <Table layout="fixed" withRowBorders={false} horizontalSpacing="sm" verticalSpacing="md" className={classes.summary} aria-label={title}>
      <Table.Thead>
        <Table.Tr>
          <Table.Th scope="col" w="25%">{text('任务维度', 'Work')}</Table.Th>
          <Table.Th scope="col" w="30%">{count}</Table.Th>
          <Table.Th scope="col">{amount}</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>{dimensions.map((dimension) => {
        const message = status(dimension)
        const { quantity, money } = metrics(dimension)
        return <Table.Tr key={dimension}>
          <Table.Td><Text size="sm" fw={600}>{groups[dimension].label}</Text></Table.Td>
          <Table.Td>{message ?? quantity}</Table.Td>
          <Table.Td>{!message && money ? money : '—'}</Table.Td>
        </Table.Tr>
      })}</Table.Tbody>
    </Table>
  </div>
}

function Evidence({ dimension, plan, onToggle, busy }: Tasks & { dimension: Dimension; plan: Plan }) {
  const text = useMarketText()
  const { pathname, state } = useLocation()
  const source = { workspace: pathname, kind: plan.kind, start: plan.start, dimension }
  const restored = state?.marketPlan
  const targetLink = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    targetLink.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  if (dimension === 'tasks') return <RecordList aria-busy={busy} inert={busy || undefined}>
    {plan.tasks.map((task, index) => <RecordListItem key={index}>
      <Checkbox label={task.title} checked={task.completed} onChange={() => onToggle(index)} />
    </RecordListItem>)}
  </RecordList>

  const channel = dimension === 'channels'
  const amount = text('商机金额', 'Opportunity amount')
  const status = dimension === 'opportunities' ? text('新建日期', 'Created') : text('跟进状态', 'Follow-up status')
  return <div className={table.regular}>
    <Table layout="fixed" stickyHeader withRowBorders={false} horizontalSpacing="md" verticalSpacing="sm" className={classes.records}>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col">{channel ? text('渠道名称', 'Channel') : text('项目名称', 'Project')}</Table.Th>
        {!channel && <Table.Th scope="col" w="26%" ta="right">{amount}</Table.Th>}
        <Table.Th scope="col" w={210}>{status}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{plan[dimension].map((target) => {
        const opportunity = 'date' in target
        const deleted = 'deleted' in target && target.deleted
        const href = channel ? `/channels?channelId=${target.id}` : `/projects/${target.id}${opportunity ? '' : '?view=follow-ups'}`
        return <Table.Tr key={target.id}>
          <Table.Td className={table.full}>
            {deleted ? <Text size="sm">{target.name} · {text('已删除', 'Deleted')}</Text>
              : <Anchor component={Link} to={href} state={{ listKey: state?.listKey, marketPlan: { ...source, id: target.id } }} size="sm"
                ref={restored?.dimension === dimension && restored.id === target.id ? targetLink : undefined}>{target.name}</Anchor>}
          </Table.Td>
          {!channel && <Table.Td data-label={amount} ta="right">{formatMoney(target.amount ?? 0)}</Table.Td>}
          <Table.Td data-label={status}>
            {opportunity ? target.date : target.followUpDate
              ? <Badge color="teal" variant="light">{text('已跟进', 'Followed up')} · {target.followUpDate}</Badge>
              : <Badge color="gray" variant="light">{text('未跟进', 'No follow-up')}</Badge>}
          </Table.Td>
        </Table.Tr>
      })}</Table.Tbody>
    </Table>
  </div>
}

export function PlanProgress({ active, onSelect, plan, canUseChannels, onToggle, busy }: ProgressProps & PlanSelection & Tasks) {
  const text = useMarketText()
  const { totals, groups, title, count, amount, status, metrics } = useProgress({ plan, canUseChannels })
  const descriptions = {
    opportunities: text('统计周期内新建且由我负责的项目', 'Projects created this period and owned by me'),
    projects: text('周期内跟进一次即完成，金额按选入时计算', 'One follow-up per project, at its planned amount'),
    channels: text('每个渠道在周期内跟进一次即完成', 'One follow-up per channel in this period'),
    tasks: text('勾选已完成的任务', 'Check off completed tasks'),
  }
  const summary = (key: Dimension) => status(key) ?? `${totals[key].count} / ${totals[key].goal}`
  const message = status(active)
  const { quantity, money } = metrics(active)
  return <div role="group" aria-label={title}>
    <PlanTabs active={active} onSelect={onSelect} caption={text('完成 / 目标', 'Done / Goal')} summaries={{
      opportunities: summary('opportunities'), projects: summary('projects'), channels: summary('channels'), tasks: summary('tasks'),
    }}>
      <PlanGroup dimension={active} aside={!message && <Text size="sm" c="dimmed">{descriptions[active]}</Text>}>
        {message ? <Empty appearance="panel" mdiPath={groups[active].icon} title={message} /> : <>
          <div className={money ? classes.metrics : undefined}>
            <Stack gap={4}><Text size="sm" c="dimmed">{count}</Text>{quantity}</Stack>
            {money && <Stack gap={4}><Text size="sm" c="dimmed">{amount}</Text>{money}</Stack>}
          </div>
          {plan[active].length ? <ScrollArea.Autosize mah="max(12rem, 100dvh - 24rem)" scrollbarSize={5} offsetScrollbars="y">
            <Evidence dimension={active} plan={plan} busy={busy} onToggle={onToggle} />
          </ScrollArea.Autosize> : <Empty appearance="compact" mdiPath={groups[active].icon} title={text('本期暂无新增商机', 'No new opportunities this period')} />}
        </>}
      </PlanGroup>
    </PlanTabs>
  </div>
}
