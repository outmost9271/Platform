import { Anchor, Badge, Button, Checkbox, Group, Progress, Stack, Table, Text } from '@mantine/core'
import { mdiChevronDown, mdiChevronUp } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useMarketText } from '@Components/projects/market'
import { formatMoney } from '@Components/projects/projectApi'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import table from '@Styles/ResponsiveTable.module.css'
import { planTotals, type Plan } from './plans'
import classes from './Plans.module.css'

type Dimension = keyof ReturnType<typeof planTotals>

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
  const { pathname } = useLocation()
  const state = { marketPlan: { workspace: pathname, kind: plan.kind, start: plan.start, dimension } }
  if (dimension === 'tasks') return <RecordList aria-busy={busy} inert={busy || undefined}>
    {plan.tasks.map((task, index) => <RecordListItem key={index}>
      <Checkbox label={task.title} checked={task.completed} onChange={() => onToggle(index)} />
    </RecordListItem>)}
  </RecordList>
  return <RecordList>
    {plan[dimension].map((target) => {
      const opportunity = 'date' in target
      const deleted = 'deleted' in target && target.deleted
      const href = dimension === 'channels' ? `/channels?channelId=${target.id}`
        : `/projects/${target.id}${opportunity ? '' : '?view=follow-ups'}`
      return <RecordListItem key={target.id}>
        {deleted ? <Text size="sm">{target.name} · {text('已删除', 'Deleted')}</Text>
          : <Anchor component={Link} to={href} state={state} size="sm">{target.name}</Anchor>}
        <Group gap="lg" flex="none">
          {'amount' in target && <Text size="sm">{formatMoney(target.amount ?? 0)}</Text>}
          {opportunity ? <Text size="sm" c="dimmed">{text('新建于', 'Created')} {target.date}</Text>
            : target.followUpDate ? <Badge color="teal" variant="light">{text('已跟进', 'Followed up')} · {target.followUpDate}</Badge>
              : <Badge color="gray" variant="light">{text('未跟进', 'No follow-up')}</Badge>}
        </Group>
      </RecordListItem>
    })}
  </RecordList>
}

export function PlanProgress({ plan, canUseChannels, onToggle, busy = false }: {
  plan: Plan; canUseChannels: boolean; onToggle?: (index: number) => void; busy?: boolean
}) {
  const text = useMarketText()
  const restored = useLocation().state?.marketPlan?.dimension
  const [open, setOpen] = useState<Partial<Record<Dimension, boolean>>>({
    tasks: true, channels: restored === 'channels', projects: restored === 'projects', opportunities: restored === 'opportunities',
  })
  const totals = planTotals(plan)
  const labels: [Dimension, string, string][] = [
    ['opportunities', text('商机工作', 'New opportunities'), text('周期内新建且由我负责的项目', 'Projects created this period and owned by me')],
    ['projects', text('项目推进', 'Project progress'), text('周期内有跟进即完成，按选入时的商机金额统计', 'One follow-up per project, at its planned amount')],
    ['channels', text('渠道工作', 'Channel work'), text('每个渠道在周期内跟进一次即完成', 'One follow-up per channel in this period')],
    ['tasks', text('其他工作', 'Other work'), text('勾选已完成的任务', 'Check off completed tasks')],
  ]
  const count = text('数量（已完成 / 目标）', 'Count (actual / goal)')
  const amount = text('金额（已完成 / 目标）', 'Amount (actual / goal)')
  return <div className={onToggle ? table.wide : classes.overview}>
    <Table layout="fixed" withRowBorders={false} horizontalSpacing="sm" verticalSpacing="md" className={classes.summary}
      aria-label={plan.kind === 'week' ? text('周计划完成情况', 'Weekly progress') : text('月计划完成情况', 'Monthly progress')}>
      <Table.Thead>
        <Table.Tr>
          <Table.Th scope="col" w={onToggle ? '32%' : '25%'}>{text('任务维度', 'Work')}</Table.Th>
          <Table.Th scope="col" w={onToggle ? '21%' : '30%'}>{count}</Table.Th>
          <Table.Th scope="col">{amount}</Table.Th>
          {onToggle && <Table.Th scope="col" w="15%" ta="end">{text('完成明细', 'Details')}</Table.Th>}
        </Table.Tr>
      </Table.Thead>
      {labels.map(([dimension, label, description]) => {
        const metric = totals[dimension]
        const restricted = dimension === 'channels' && !canUseChannels
        const hasItems = !restricted && plan[dimension].length > 0
        const expanded = hasItems && open[dimension] === true
        return <Table.Tbody key={dimension}>
          <Table.Tr>
            <Table.Td className={table.primary}>
              <Text size="sm" fw={600}>{label}</Text>
              {onToggle && <Text mt={4} c="dimmed" size="xs">{description}</Text>}
            </Table.Td>
            <Table.Td data-label={count}>
              {restricted ? text('无渠道权限', 'No channel access') : !metric.goal && dimension !== 'opportunities'
                ? <Text size="sm" c="dimmed">{text('未安排', 'Not planned')}</Text>
                : <Metric actual={metric.count} goal={metric.goal} label={`${label} · ${count}`} />}
            </Table.Td>
            <Table.Td data-label={amount}>
              {'amount' in metric && (dimension === 'opportunities' || hasItems)
                ? <Metric money actual={metric.amount} goal={metric.amountGoal} label={`${label} · ${amount}`} /> : '—'}
            </Table.Td>
            {onToggle && <Table.Td ta="end" className={table.action}>
              {hasItems ? <Button variant="subtle" size="compact-sm" aria-expanded={expanded}
                aria-label={text(`${label}明细`, `${label} details`)} onClick={() => setOpen({ ...open, [dimension]: !expanded })}
                rightSection={<Icon path={expanded ? mdiChevronUp : mdiChevronDown} size={0.75} aria-hidden="true" />}>
                {expanded ? text('收起', 'Hide') : text('展开', 'Show')}
              </Button> : '—'}
            </Table.Td>}
          </Table.Tr>
          {expanded && onToggle && <Table.Tr><Table.Td colSpan={4} pt={0}>
            <Evidence plan={plan} dimension={dimension} onToggle={onToggle} busy={busy} />
          </Table.Td></Table.Tr>}
        </Table.Tbody>
      })}
    </Table>
  </div>
}
