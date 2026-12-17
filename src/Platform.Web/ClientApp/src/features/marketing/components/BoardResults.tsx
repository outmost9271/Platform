import { Badge, Group, Progress, SegmentedControl, Stack, Table, Text, Title, UnstyledButton } from '@mantine/core'
import { mdiCalendarMonthOutline, mdiCalendarWeekOutline, mdiChevronRight } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState, type ReactNode } from 'react'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { formatMoney } from '@Shared/utils/currency'
import { ListFooter } from '@Shared/ui/ListFooter'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { amountOf, execution, percent, type BoardResponse, type BoardView, type Counts, type DetailKind, type Member, type Metrics } from '../model/board'
import type { PlanKind } from '../model/plans'
import { BoardDetails } from './BoardDetails'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import classes from '../Board.module.css'

const rateText = (value: number | null) => value === null ? '—' : `${value}%`

type OpenMetric = (dimension: DetailKind, trigger: HTMLButtonElement, source?: string) => void
type OpenMember = (userId: string, trigger: HTMLButtonElement) => void

function DrillLabel({ label, open, returnTo }: { label: string; open?: (trigger: HTMLButtonElement) => void; returnTo?: string }) {
  if (!open) return <>{label}</>
  return <UnstyledButton className={classes.drill} type="button" aria-haspopup="dialog"
    data-autofocus={returnTo === label || undefined} onClick={(event) => open(event.currentTarget)}>
    {label}<Icon path={mdiChevronRight} size={0.72} aria-hidden="true" />
  </UnstyledButton>
}

function Rate({ label, metric }: { label: string; metric: Counts }) {
  const rate = percent(metric)
  return <Group wrap="nowrap" gap="sm">
    {rate !== null && <Progress flex={1} size={6} value={Math.min(100, rate)} aria-label={label} />}
    <Text size="sm" fw={600} ta="right" miw="3.75rem">{rateText(rate)}</Text>
  </Group>
}

function Summary({ totals, weekly, group, open, returnTo }: {
  totals: Metrics; weekly: boolean; group: boolean; open?: OpenMetric; returnTo?: string
}) {
  const text = useBilingualText()
  const amount = { label: text('商机金额达成率', 'Opportunity amount attainment'), dimension: 'opportunities',
    metric: amountOf(totals.opportunities), format: formatMoney } as const
  const stats = weekly ? [
    { label: text('任务执行率', 'Task execution'), dimension: 'execution', metric: execution(totals), format: String },
    { label: text('商机数量达成率', 'Opportunity count attainment'), dimension: 'opportunities', metric: totals.opportunities, format: String },
    amount,
  ] as const : [amount]
  return <Stack gap="xs">
    <div className={classes.summary}>
      {stats.map(({ label, dimension, metric, format }) => {
        const rate = percent(metric)
        return <Stack gap="xs" key={label} role="group" aria-label={label} className={open && classes.clickable}>
          <Text size="sm" c="dimmed" component="div">
            <DrillLabel label={label} returnTo={returnTo} open={open && ((trigger) => open(dimension, trigger, label))} />
          </Text>
          <Group justify="space-between" gap="xs" align="baseline" className={classes.values}>
            <Text fz={26} fw={650} lh={1.25}>{rateText(rate)}</Text>
            <Text size="sm">{format(metric.count)} <Text span inherit c="dimmed">/ {format(metric.goal)}</Text></Text>
          </Group>
          {rate !== null && <Progress value={Math.min(rate, 100)} size={6} aria-label={label} w="100%" />}
        </Stack>
      })}
    </div>
    {(weekly || group) && <Text size="sm" c="dimmed">{weekly && (totals.channels
      ? text('任务执行率按项目推进、渠道跟进和其他工作的完成项数占计划项数计算。', 'Task execution counts completed projects, channels and other tasks against planned items.')
      : text('无渠道权限，任务执行率只统计项目推进和其他工作。', 'Channel data is restricted. Execution includes only projects and other tasks.'))}
      {group && text(' 仅汇总已填写的计划。', ' Only filled plans are included.')}
    </Text>}
  </Stack>
}

type Indicator = { title: string; dimension: keyof Metrics; value: (m: Metrics) => Counts; money?: boolean }

function useIndicators(weekly: boolean, channels: boolean) {
  const text = useBilingualText()
  const amount: Indicator = { title: text('商机金额', 'Opportunity amount'), dimension: 'opportunities', value: (m) => amountOf(m.opportunities), money: true }
  if (!weekly) return [amount]
  const columns: Indicator[] = [
    { title: text('商机数量', 'New opportunities'), dimension: 'opportunities', value: (m) => m.opportunities },
    amount,
    { title: text('项目推进', 'Project follow-ups'), dimension: 'projects', value: (m) => m.projects },
  ]
  if (channels) columns.push({ title: text('渠道跟进', 'Channel follow-ups'), dimension: 'channels', value: (m) => m.channels! })
  columns.push({ title: text('其他工作', 'Other tasks'), dimension: 'tasks', value: (m) => m.tasks })
  return columns
}

function PersonalTable({ totals, kind, open, returnTo }: { totals: Metrics; kind: PlanKind; open: OpenMetric; returnTo?: string }) {
  const text = useBilingualText()
  const columns = useIndicators(kind === 'week', Boolean(totals.channels))
  const title = {
    year: text('年计划完成情况', 'Yearly progress'), quarter: text('季计划完成情况', 'Quarterly progress'),
    month: text('月计划完成情况', 'Monthly progress'), week: text('周计划完成情况', 'Weekly progress'),
  }[kind]
  const goal = text('目标', 'Target')
  const actual = text('已完成', 'Actual')
  const remaining = text('距目标还差', 'Remaining')
  const rate = text('完成率', 'Attainment')
  return <div className={table.regular}>
    <BusinessTable variant="metrics" layout="fixed" aria-label={title}>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col">{text('工作指标', 'Indicator')}</Table.Th>
        <Table.Th scope="col" ta="right">{goal}</Table.Th>
        <Table.Th scope="col" ta="right">{actual}</Table.Th>
        <Table.Th scope="col" ta="right">{remaining}</Table.Th>
        <Table.Th scope="col" w="29%">{rate}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{columns.map((column) => {
        const metric = column.value(totals)
        const format = column.money ? formatMoney : String
        return <Table.Tr key={column.title}>
          <Table.Td className={table.full}>
            <TableTrigger data-autofocus={returnTo === column.title || undefined}
              onClick={(event) => open(column.dimension, event.currentTarget, column.title)}>{column.title}</TableTrigger>
          </Table.Td>
          <Table.Td data-label={goal} ta="right">{format(metric.goal)}</Table.Td>
          <Table.Td data-label={actual} ta="right">{format(metric.count)}</Table.Td>
          <Table.Td data-label={remaining} ta="right">{metric.goal ? format(Math.max(0, metric.goal - metric.count)) : '—'}</Table.Td>
          <Table.Td data-label={rate}><Rate metric={metric} label={`${column.title} · ${rate}`} /></Table.Td>
        </Table.Tr>
      })}</Table.Tbody>
    </BusinessTable>
  </div>
}

const pageSize = 20
type Display = { mode: string; setMode: (mode: string) => void; totals: Metrics | null }

function MemberTable({ items, totals, weekly, channels, mode, setMode, open, openMember }: Display & {
  items: Member[]; weekly: boolean; channels: boolean; open?: OpenMetric; openMember?: OpenMember
}) {
  const text = useBilingualText()
  const [page, setPage] = useState(1)
  const current = Math.min(page, Math.max(1, Math.ceil(items.length / pageSize)))
  const columns = useIndicators(weekly, channels)
  const title = text('成员明细', 'Member breakdown')
  const executionLabel = text('任务执行率', 'Task execution')
  const status = { missing: text('未创建', 'Not created'), pending: text('待填写', 'Pending'), filled: text('已填写', 'Filled in') }
  function cells(metrics: Metrics | null, aggregate = false) {
    function cell(label: string, dimension: DetailKind, value: ReactNode) {
      const openTotal = aggregate && metrics && open
      return <Table.Td key={label} data-label={label} className={openTotal ? classes.clickable : undefined}>
        {openTotal ? <UnstyledButton className={classes.totalButton} type="button" aria-haspopup="dialog"
          aria-label={text(`查看全组${label}明细`, `Team ${label} details`)} onClick={(event) => openTotal(dimension, event.currentTarget)}>
          {value}
        </UnstyledButton> : value}
      </Table.Td>
    }
    return <>
      {columns.map((column) => {
        const metric = metrics && column.value(metrics)
        const format = column.money ? formatMoney : String
        return cell(column.title, column.dimension, !metric ? '—' : mode === 'rates' ? rateText(percent(metric)) : weekly && column.money ? <>
          {formatMoney(metric.count)}
          <Text span display="block" size="xs" c="dimmed">{text('目标', 'Target')} {formatMoney(metric.goal)}</Text>
        </> : <>{format(metric.count)} <Text span inherit c="dimmed">/ {format(metric.goal)}</Text></>)
      })}
      {weekly && cell(executionLabel, 'execution', <Text span size="sm" fw={600}>{metrics ? rateText(percent(execution(metrics))) : '—'}</Text>)}
    </>
  }
  return <Stack gap="md">
    <WorkspaceToolbar>
      <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
      <SegmentedControl h="var(--app-toolbar-field-size)" aria-label={text('明细显示方式', 'Display mode')} value={mode} onChange={setMode} data={[
        { value: 'values', label: text('完成 / 目标', 'Actual / target') }, { value: 'rates', label: text('百分比', 'Percentage') },
      ]} />
    </WorkspaceToolbar>
    <div className={weekly ? table.wide : table.regular}>
      <BusinessTable variant="metrics" layout="fixed" horizontalSpacing="sm" aria-label={title}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w={weekly ? '15%' : undefined}>{text('成员', 'Member')}</Table.Th>
          <Table.Th scope="col" w={weekly ? '9%' : undefined}>{text('计划状态', 'Status')}</Table.Th>
          {columns.map((column) => <Table.Th scope="col" key={column.title} w={weekly && column.money ? '16%' : undefined}>{column.title}</Table.Th>)}
          {weekly && <Table.Th scope="col">{executionLabel}</Table.Th>}
        </Table.Tr></Table.Thead>
        <Table.Tbody>
          <Table.Tr className={classes.total}><Table.Td colSpan={2} className={table.full}>{text('合计', 'Total')}</Table.Td>{cells(totals, true)}</Table.Tr>
          {items.slice((current - 1) * pageSize, current * pageSize).map((member) => <Table.Tr key={member.userId}>
            <Table.Td fw={600}>{openMember
              ? <TableTrigger onClick={(event) => openMember(member.userId, event.currentTarget)}>{member.name}</TableTrigger>
              : member.name}</Table.Td>
            <Table.Td><Badge color={member.status === 'filled' ? 'teal' : member.status === 'pending' ? 'orange' : 'gray'} variant="light">{status[member.status]}</Badge></Table.Td>
            {cells(member.metrics)}
          </Table.Tr>)}
        </Table.Tbody>
      </BusinessTable>
    </div>
    <ListFooter page={current} pageSize={pageSize} total={items.length} onPageChange={setPage}>
      {text(`共 ${items.length} 人`, `${items.length} members`)}
    </ListFooter>
  </Stack>
}

export function BoardResults({ data, view, group, userId, onDenied, totals, mode, setMode }: Display & {
  data: BoardResponse; view: BoardView; group?: { id: string; name: string }; userId: string; onDenied: () => void
}) {
  const text = useBilingualText()
  const weekly = data.kind === 'week'
  const personal = view === 'personal'
  const [selection, setSelection] = useState<{ id: string; trigger: HTMLButtonElement; returnTo?: string }>()
  const [detail, setDetail] = useState<{ dimension: DetailKind; trigger: HTMLButtonElement }>()
  const member = selection && data.items.find((item) => item.userId === selection.id)
  const current = member ? member.metrics : totals
  const open: OpenMetric = (dimension, trigger, source) => {
    // The member dialog reactivates its focus trap after the detail closes. Mark the exact entry, not just the shared dimension.
    if (selection) setSelection({ ...selection, returnTo: source })
    setDetail({ dimension, trigger })
  }
  const drill = personal || group ? open : undefined
  // Do not keep a removed member's data, or turn a revoked member drill-down into a team query.
  if (selection && !member) setSelection(undefined)
  if (detail && (!current || (selection && !member) || (detail.dimension === 'channels' && !current.channels))) setDetail(undefined)
  function closeMember() {
    setSelection(undefined)
    queueMicrotask(() => selection?.trigger.focus({ preventScroll: true }))
  }
  function closeDetail() {
    setDetail(undefined)
    if (!selection) queueMicrotask(() => detail?.trigger.focus({ preventScroll: true }))
  }
  if (!data.items.length) return <Empty appearance="panel" title={text('当前范围没有成员', 'No members in this scope')} />
  const missing = data.items[0].status === 'missing'
  if (personal && !totals) return <Empty appearance="panel" iconSize={2} mdiPath={weekly ? mdiCalendarWeekOutline : mdiCalendarMonthOutline}
    title={missing ? {
      year: text('这一年还没有计划', 'No plan for this year'), quarter: text('这个季度还没有计划', 'No plan for this quarter'),
      month: text('这个月还没有计划', 'No plan for this month'), week: text('这一周还没有计划', 'No plan for this week'),
    }[data.kind] : text('计划待填写', 'Plan not filled in')}
    description={weekly ? text('填写目标和工作安排后，即可查看执行进度。', 'Fill in your goals and tasks to see progress.')
      : text('填写商机金额目标后，即可查看达成进度。', 'Set an opportunity amount target to see progress.')} />
  return <Stack gap="md" role={personal ? 'region' : undefined} aria-label={personal ? text('我的计划', 'My plan') : undefined}>
    {totals && <Summary totals={totals} weekly={weekly} group={!personal} open={drill} />}
    {personal && totals ? <PersonalTable totals={totals} kind={data.kind} open={open} />
      : <MemberTable items={data.items} totals={totals} weekly={weekly} channels={data.canUseChannels} mode={mode} setMode={setMode}
          open={drill} openMember={group && ((id, trigger) => setSelection({ id, trigger }))} />}
    {member && group && <DraggableModal opened title={text(`${member.name} · 个人看板`, `${member.name} · Personal board`)}
      size="min(68rem, 86vw)" onClose={closeMember} returnFocus={false} trapFocus={!detail}
      closeOnClickOutside={!detail} closeOnEscape={!detail} attributes={{ content: { inert: !!detail || undefined } }}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">{group.name} · {data.start} – {data.end}</Text>
        {member.metrics ? <>
          <Summary totals={member.metrics} weekly={weekly} group={false} open={open} returnTo={selection?.returnTo} />
          <PersonalTable totals={member.metrics} kind={data.kind} open={open} returnTo={selection?.returnTo} />
        </> : <Empty appearance="panel" title={member.status === 'missing' ? text('本期未创建计划', 'No plan for this period')
          : text('计划待填写', 'Plan not filled in')} />}
      </Stack>
    </DraggableModal>}
    {detail && (personal || group) && <BoardDetails period={data} dimension={detail.dimension} userId={userId}
      target={group ? { scope: 'team', groupId: group.id, memberId: selection?.id } : { scope: 'personal' }}
      name={member?.name ?? group?.name ?? data.items[0].name} canUseChannels={data.canUseChannels} close={closeDetail} onDenied={onDenied} />}
  </Stack>
}
