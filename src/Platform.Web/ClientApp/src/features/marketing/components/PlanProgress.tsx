import { Badge, Checkbox, Progress, ScrollArea, Stack, Table, Text } from '@mantine/core'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Empty } from '@Shared/ui/Empty'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { formatMoney } from '@Shared/utils/currency'
import { BusinessTable, RecordDialog } from '@Shared/ui/BusinessTable'
import { RecordButton, RecordList } from '@Shared/ui/RecordList'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { PerformanceNote } from './AmountFields'
import { PlanTabs, usePlanGroups, type Dimension, type PlanSelection } from './PlanGroup'
import { planTotals, type Plan } from '../model/plans'
import { planWorkspace } from '../public/planLinks'
import { usePlanLabels } from '../hooks/usePlanLabels'
import classes from '../Plans.module.css'

type ProgressProps = { plan: Plan; canUseChannels: boolean }
type Tasks = { onToggle: (index: number) => void; busy: boolean }

function Metric({ actual, goal, money, label }: { actual: number | null; goal: number; money?: boolean; label: string }) {
  const format = money ? formatMoney : String
  return <Stack gap={6} className={classes.metric}>
    <Text size="sm" fw={600}>
      {actual === null ? '—' : format(actual)} <Text span inherit c="dimmed" fw={400}>/ {format(goal)}</Text>
    </Text>
    {actual !== null && goal > 0 && <Progress aria-label={label} size={5} value={actual >= goal ? 100 : Math.floor(actual / goal * 1000) / 10} />}
  </Stack>
}

function useProgress({ plan, canUseChannels }: ProgressProps) {
  const text = useBilingualText()
  const totals = planTotals(plan)
  const groups = usePlanGroups()
  const count = text('数量（已完成 / 目标）', 'Count (actual / goal)')
  const amount = text('商机金额（已完成 / 目标）', 'Opportunity amount (actual / goal)')
  const performance = text('业绩（已完成 / 目标）', 'Sales (actual / goal)')
  const { names } = usePlanLabels()
  const title = text(`${names[plan.kind]}完成情况`, `${names[plan.kind]} progress`)
  function status(dimension: Dimension) {
    if (dimension === 'channels' && !canUseChannels) return text('无渠道权限', 'No channel access')
    if (!totals[dimension].goal && dimension !== 'opportunities') return text('未安排', 'Not planned')
  }
  return { totals, groups, count, amount, performance, title, status }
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
  const { state } = useLocation()
  const source = { workspace: planWorkspace, kind: plan.kind, start: plan.start, dimension }
  const restored = state?.marketPlan
  const targetLink = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    targetLink.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  if (dimension === 'tasks') return <TaskList key={plan.version} plan={plan} busy={busy} onToggle={onToggle} />

  const channel = dimension === 'channels'
  const amount = text('商机金额', 'Opportunity amount')
  const status = dimension === 'opportunities' ? text('新建日期', 'Created')
    : channel ? text('完成状态', 'Status') : text('跟进状态', 'Follow-up status')
  const done = channel ? text('已完成', 'Done') : text('已跟进', 'Followed up')
  const pending = channel ? text('未完成', 'Open') : text('未跟进', 'No follow-up')
  return <div className={table.regular}>
    <BusinessTable variant={channel ? 'plain' : 'clickable'} layout="fixed" stickyHeader tabularNums>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col">{channel ? text('渠道名称', 'Channel') : text('项目名称', 'Project')}</Table.Th>
        {dimension === 'opportunities' && <Table.Th scope="col" w="26%" ta="right">{amount}</Table.Th>}
        <Table.Th scope="col" w={210}>{status}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{plan[dimension].map((target) => {
        const opportunity = 'date' in target
        const deleted = 'deleted' in target && target.deleted
        return <Table.Tr key={target.id}>
          <Table.Td className={table.full}>
            {channel ? <Text size="sm">{target.name}{deleted && ` · ${text('已删除', 'Deleted')}`}</Text>
              : <Link className={classes.target} to={`/projects/${target.id}${opportunity ? '' : '?view=follow-ups'}`}
                state={{ listKey: state?.listKey, marketPlan: { ...source, id: target.id } }}
                ref={restored?.dimension === dimension && restored.id === target.id ? targetLink : undefined}>
                {target.name}
              </Link>}
          </Table.Td>
          {opportunity && <Table.Td data-label={amount} ta="right">{formatMoney(target.amount)}</Table.Td>}
          <Table.Td data-label={status}>
            {opportunity ? target.date : target.followUpDate
              ? <Badge color="teal" variant="light">{done} · {target.followUpDate}</Badge>
              : <Badge color="gray" variant="light">{pending}</Badge>}
          </Table.Td>
        </Table.Tr>
      })}</Table.Tbody>
    </BusinessTable>
  </div>
}

export function PlanProgress({ active, onSelect, plan, parentAmount, canUseChannels, onToggle, busy }: ProgressProps & PlanSelection & Tasks & {
  parentAmount: number | null
}) {
  const text = useBilingualText()
  const { totals, groups, title, count, amount, performance, status } = useProgress({ plan, canUseChannels })
  const descriptions = {
    opportunities: text('商机统计本期新建且由我负责的项目。', 'Opportunities are projects created this period and owned by me.'),
    projects: text('每个项目在周期内跟进一次即完成', 'One follow-up per project in this period'),
    channels: text('本周客户跟进中选为「商机来源」的渠道计为完成，每个渠道只计一次。',
      'Each channel selected as an opportunity source in a customer follow-up this week counts once.'),
    tasks: text('点击任务，在弹窗中勾选或取消完成。', 'Open a task to mark it complete or incomplete.'),
  }
  const { breakdown } = usePlanLabels()
  const amounts = <>
    <Stack gap={4} role="group" aria-label={amount}>
      <Text size="sm" c="dimmed">{amount}</Text>
      <Metric money actual={totals.opportunities.amount} goal={totals.opportunities.amountGoal} label={amount} />
      {plan.kind !== 'year' && <Text size="sm" c="dimmed">
        {text('商机目标分解：', 'Opportunity target breakdown: ')}{breakdown(plan, plan.opportunityAmount, parentAmount)}
      </Text>}
    </Stack>
    <Stack gap={4} role="group" aria-label={performance}>
      <Text size="sm" c="dimmed">{performance}</Text>
      <Metric money actual={plan.completedPerformance} goal={plan.performanceTarget} label={performance} />
      <PerformanceNote />
    </Stack>
  </>
  if (plan.kind !== 'week') return <Stack role="group" aria-label={title} gap="md">
    <div className={classes.metrics}>{amounts}</div>
    <Text size="sm" c="dimmed">{descriptions.opportunities}</Text>
    {plan.opportunities.length ? <Evidence dimension="opportunities" plan={plan} busy={busy} onToggle={onToggle} />
      : <Empty appearance="compact" mdiPath={groups.opportunities.icon} title={text('本期暂无新增商机', 'No new opportunities this period')} />}
  </Stack>
  const summary = (key: Dimension) => status(key) ?? `${totals[key].count} / ${totals[key].goal}`
  const message = status(active)
  const opportunities = active === 'opportunities'
  return <div role="group" aria-label={title}>
    <PlanTabs active={active} onSelect={onSelect} caption={text('完成 / 目标', 'Done / Goal')} summaries={{
      opportunities: summary('opportunities'), projects: summary('projects'), channels: summary('channels'), tasks: summary('tasks'),
    }}>
      {message ? <Empty appearance="panel" mdiPath={groups[active].icon} title={message} /> : <>
        <Text size="sm" c="dimmed">{descriptions[active]}</Text>
        <div className={opportunities ? classes.metrics : undefined}>
          <Stack gap={4} className={classes.quantity}>
            <Text size="sm" c="dimmed">{count}</Text>
            <Metric actual={totals[active].count} goal={totals[active].goal} label={`${groups[active].label} · ${count}`} />
          </Stack>
          {opportunities && amounts}
        </div>
        {plan[active].length ? <ScrollArea.Autosize mah="max(12rem, 100dvh - 24rem)" scrollbarSize={5} offsetScrollbars="y">
          <Evidence dimension={active} plan={plan} busy={busy} onToggle={onToggle} />
        </ScrollArea.Autosize> : <Empty appearance="compact" mdiPath={groups[active].icon} title={text('本期暂无新增商机', 'No new opportunities this period')} />}
      </>}
    </PlanTabs>
  </div>
}
