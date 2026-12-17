import { Badge, Checkbox, Progress, ScrollArea, Stack, Table, Text } from '@mantine/core'
import { mdiArrowRight } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Empty } from '@Shared/ui/Empty'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { formatMoney } from '@Shared/utils/currency'
import { BusinessTable, RecordDialog } from '@Shared/ui/BusinessTable'
import { RecordButton, RecordList } from '@Shared/ui/RecordList'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { PlanTabs, usePlanGroups, type Dimension, type PlanSelection } from './PlanGroup'
import { planTotals, type Plan } from '../model/plans'
import classes from '../Plans.module.css'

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
  const text = useBilingualText()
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

function TaskList({ plan, busy, onToggle }: Tasks & { plan: Plan }) {
  const text = useBilingualText()
  const [selected, setSelected] = useState<number>()
  const current = selected === undefined ? undefined : plan.tasks[selected]
  const title = text('其他工作', 'Other tasks')
  return <>
    <RecordList variant="clickable" aria-label={title} aria-busy={busy} inert={busy || undefined}>
      {plan.tasks.map((task, index) => <li key={index}>
        <RecordButton className={classes.task} onClick={() => setSelected(index)}>
          <span data-record-title>{task.title}</span>
          <Badge component="span" color={task.completed ? 'teal' : 'gray'} variant="light">
            {task.completed ? text('已完成', 'Completed') : text('未完成', 'Open')}
          </Badge>
        </RecordButton>
      </li>)}
    </RecordList>
    {current && selected !== undefined && <RecordDialog title={title} size="md" onClose={() => setSelected(undefined)} busy={busy}>
      <Checkbox label={current.title} checked={current.completed} onChange={() => {
        setSelected(undefined)
        onToggle(selected)
      }} />
    </RecordDialog>}
  </>
}

function Evidence({ dimension, plan, onToggle, busy }: Tasks & { dimension: Dimension; plan: Plan }) {
  const text = useBilingualText()
  const { pathname, state } = useLocation()
  const source = { workspace: pathname, kind: plan.kind, start: plan.start, dimension }
  const restored = state?.marketPlan
  const targetLink = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    targetLink.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  if (dimension === 'tasks') return <TaskList key={plan.version} plan={plan} busy={busy} onToggle={onToggle} />

  const channel = dimension === 'channels'
  const amount = text('商机金额', 'Opportunity amount')
  const status = dimension === 'opportunities' ? text('新建日期', 'Created') : text('跟进状态', 'Follow-up status')
  return <div className={table.regular}>
    <BusinessTable variant="clickable" layout="fixed" stickyHeader tabularNums>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col">{channel ? text('渠道名称', 'Channel') : text('项目名称', 'Project')}</Table.Th>
        {dimension === 'opportunities' && <Table.Th scope="col" w="26%" ta="right">{amount}</Table.Th>}
        <Table.Th scope="col" w={210}>{status}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{plan[dimension].map((target) => {
        const opportunity = 'date' in target
        const deleted = 'deleted' in target && target.deleted
        const href = channel ? `/channels?channelId=${target.id}` : `/projects/${target.id}${opportunity ? '' : '?view=follow-ups'}`
        return <Table.Tr key={target.id}>
          <Table.Td className={table.full}>
            {deleted ? <Text size="sm">{target.name} · {text('已删除', 'Deleted')}</Text>
              : <Link className={classes.target} to={href} state={{ listKey: state?.listKey, marketPlan: { ...source, id: target.id } }}
                ref={restored?.dimension === dimension && restored.id === target.id ? targetLink : undefined}>
                {target.name}<Icon path={mdiArrowRight} size={0.8} aria-hidden="true" />
              </Link>}
          </Table.Td>
          {opportunity && <Table.Td data-label={amount} ta="right">{formatMoney(target.amount)}</Table.Td>}
          <Table.Td data-label={status}>
            {opportunity ? target.date : target.followUpDate
              ? <Badge color="teal" variant="light">{text('已跟进', 'Followed up')} · {target.followUpDate}</Badge>
              : <Badge color="gray" variant="light">{text('未跟进', 'No follow-up')}</Badge>}
          </Table.Td>
        </Table.Tr>
      })}</Table.Tbody>
    </BusinessTable>
  </div>
}

export function PlanProgress({ active, onSelect, plan, canUseChannels, onToggle, busy }: ProgressProps & PlanSelection & Tasks) {
  const text = useBilingualText()
  const { totals, groups, title, count, amount, status, metrics } = useProgress({ plan, canUseChannels })
  const descriptions = {
    opportunities: text('统计周期内新建且由我负责的项目', 'Projects created this period and owned by me'),
    projects: text('每个项目在周期内跟进一次即完成', 'One follow-up per project in this period'),
    channels: text('每个渠道在周期内跟进一次即完成', 'One follow-up per channel in this period'),
    tasks: text('点击任务，在弹窗中勾选或取消完成。', 'Open a task to mark it complete or incomplete.'),
  }
  const summary = (key: Dimension) => status(key) ?? `${totals[key].count} / ${totals[key].goal}`
  const message = status(active)
  const { quantity, money } = metrics(active)
  return <div role="group" aria-label={title}>
    <PlanTabs active={active} onSelect={onSelect} caption={text('完成 / 目标', 'Done / Goal')} summaries={{
      opportunities: summary('opportunities'), projects: summary('projects'), channels: summary('channels'), tasks: summary('tasks'),
    }}>
      {message ? <Empty appearance="panel" mdiPath={groups[active].icon} title={message} /> : <>
        <Text size="sm" c="dimmed">{descriptions[active]}</Text>
        <div className={money ? classes.metrics : undefined}>
          <Stack gap={4}><Text size="sm" c="dimmed">{count}</Text>{quantity}</Stack>
          {money && <Stack gap={4}><Text size="sm" c="dimmed">{amount}</Text>{money}</Stack>}
        </div>
        {plan[active].length ? <ScrollArea.Autosize mah="max(12rem, 100dvh - 24rem)" scrollbarSize={5} offsetScrollbars="y">
          <Evidence dimension={active} plan={plan} busy={busy} onToggle={onToggle} />
        </ScrollArea.Autosize> : <Empty appearance="compact" mdiPath={groups[active].icon} title={text('本期暂无新增商机', 'No new opportunities this period')} />}
      </>}
    </PlanTabs>
  </div>
}
