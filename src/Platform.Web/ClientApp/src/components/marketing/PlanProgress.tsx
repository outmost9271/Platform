import { Anchor, Badge, Checkbox, Progress, ScrollArea, Stack, Table, Text } from '@mantine/core'
import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import { useMarketText } from '@Components/projects/market'
import { formatMoney } from '@Components/projects/projectApi'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { PlanGroup, usePlanGroups, type Dimension } from './PlanGroup'
import { planTotals, type Plan } from './plans'
import classes from './Plans.module.css'

function Metric({ actual, goal, money, label }: { actual: number; goal: number; money?: boolean; label: string }) {
  const format = money ? formatMoney : String
  return <Stack gap={6} className={classes.metric}>
    <Text size="sm" fw={600}>
      {format(actual)} <Text span inherit c="dimmed" fw={400}>/ {format(goal)}</Text>
    </Text>
    {goal > 0 && <Progress aria-label={label} size={5} value={actual >= goal ? 100 : Math.floor(actual / goal * 1000) / 10} />}
  </Stack>
}

function Evidence({ dimension, plan, onToggle, busy }: {
  dimension: Dimension; plan: Plan; onToggle: (index: number) => void; busy: boolean
}) {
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
  return <RecordList className={classes.targets}>
    {plan[dimension].map((target) => {
      const opportunity = 'date' in target
      const deleted = 'deleted' in target && target.deleted
      const href = dimension === 'channels' ? `/channels?channelId=${target.id}`
        : `/projects/${target.id}${opportunity ? '' : '?view=follow-ups'}`
      return <RecordListItem key={target.id}>
        {deleted ? <Text size="sm">{target.name} · {text('已删除', 'Deleted')}</Text>
          : <Anchor component={Link} to={href} state={{ listKey: state?.listKey, marketPlan: { ...source, id: target.id } }} size="sm"
            ref={restored?.dimension === dimension && restored.id === target.id ? targetLink : undefined}>{target.name}</Anchor>}
        {'amount' in target && <Text size="sm">{formatMoney(target.amount ?? 0)}</Text>}
        {opportunity ? <Text size="sm" c="dimmed">{text('新建于', 'Created')} {target.date}</Text>
          : target.followUpDate ? <Badge color="teal" variant="light">{text('已跟进', 'Followed up')} · {target.followUpDate}</Badge>
            : <Badge color="gray" variant="light">{text('未跟进', 'No follow-up')}</Badge>}
      </RecordListItem>
    })}
  </RecordList>
}

export function PlanProgress({ plan, canUseChannels, onToggle, busy = false }: {
  plan: Plan; canUseChannels: boolean; onToggle?: (index: number) => void; busy?: boolean
}) {
  const text = useMarketText()
  const totals = planTotals(plan)
  const groups = usePlanGroups()
  const descriptions = {
    opportunities: text('统计周期内新建且由我负责的项目', 'Projects created this period and owned by me'),
    projects: text('周期内跟进一次即完成，金额按选入时计算', 'One follow-up per project, at its planned amount'),
    channels: text('每个渠道在周期内跟进一次即完成', 'One follow-up per channel in this period'),
    tasks: text('勾选已完成的任务', 'Check off completed tasks'),
  }
  const count = text('数量（已完成 / 目标）', 'Count (actual / goal)')
  const amount = text('金额（已完成 / 目标）', 'Amount (actual / goal)')
  const title = plan.kind === 'week' ? text('周计划完成情况', 'Weekly progress') : text('月计划完成情况', 'Monthly progress')
  const rows = (Object.keys(groups) as Dimension[]).map((dimension) => {
    const { label } = groups[dimension]
    const metric = totals[dimension]
    const restricted = dimension === 'channels' && !canUseChannels
    const unplanned = !metric.goal && dimension !== 'opportunities'
    const quantity = restricted ? text('无渠道权限', 'No channel access') : unplanned ? text('未安排', 'Not planned')
      : <Metric actual={metric.count} goal={metric.goal} label={`${label} · ${count}`} />
    const money = 'amount' in metric && !unplanned
      ? <Metric money actual={metric.amount} goal={metric.amountGoal} label={`${label} · ${amount}`} /> : null
    if (!onToggle) return <Table.Tr key={dimension}>
      <Table.Td><Text size="sm" fw={600}>{label}</Text></Table.Td>
      <Table.Td>{quantity}</Table.Td>
      <Table.Td>{money ?? '—'}</Table.Td>
    </Table.Tr>
    return <PlanGroup key={dimension} dimension={dimension}
      aside={<Text size="xs" c="dimmed">{restricted || unplanned ? quantity : descriptions[dimension]}</Text>}>
      {!restricted && !unplanned && <>
        <div className={money ? classes.metrics : undefined}>
          <Stack gap={4}><Text size="xs" c="dimmed">{count}</Text>{quantity}</Stack>
          {money && <Stack gap={4}><Text size="xs" c="dimmed">{amount}</Text>{money}</Stack>}
        </div>
        {plan[dimension].length ? <ScrollArea.Autosize mah={220} scrollbarSize={5} offsetScrollbars="y" className={classes.details}>
          <Evidence dimension={dimension} plan={plan} busy={busy} onToggle={onToggle} />
        </ScrollArea.Autosize> : <Text size="sm" c="dimmed">{text('本期暂无新增商机', 'No new opportunities this period')}</Text>}
      </>}
    </PlanGroup>
  })
  if (onToggle) return <div className={classes.sheet} role="group" aria-label={title}>{rows}</div>
  return <div className={classes.overview}>
    <Table layout="fixed" withRowBorders={false} horizontalSpacing="sm" verticalSpacing="md" className={classes.summary} aria-label={title}>
      <Table.Thead>
        <Table.Tr>
          <Table.Th scope="col" w="25%">{text('任务维度', 'Work')}</Table.Th>
          <Table.Th scope="col" w="30%">{count}</Table.Th>
          <Table.Th scope="col">{amount}</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>{rows}</Table.Tbody>
    </Table>
  </div>
}
