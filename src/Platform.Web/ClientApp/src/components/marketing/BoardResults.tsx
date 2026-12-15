import { Badge, Button, Group, Progress, SegmentedControl, Stack, Table, Text, Title, UnstyledButton } from '@mantine/core'
import { mdiArrowRight, mdiCalendarMonthOutline, mdiCalendarWeekOutline, mdiChevronRight, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { useMarketText } from '@Components/projects/market'
import { formatMoney } from '@Components/projects/projectApi'
import { ListFooter } from '@Components/ui/ListFooter'
import table from '@Styles/ResponsiveTable.module.css'
import { amountOf, execution, percent, type BoardResponse, type BoardView, type Counts, type DetailKind, type Member, type Metrics } from './board'
import { BoardDetails } from './BoardDetails'
import { entryPath } from './plans'
import classes from './Board.module.css'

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

function Summary({ totals, group, open, returnTo }: { totals: Metrics; group: boolean; open?: OpenMetric; returnTo?: string }) {
  const text = useMarketText()
  const stats = [
    { label: text('任务执行率', 'Task execution'), dimension: 'execution', metric: execution(totals), format: String },
    { label: text('商机数量达成率', 'Opportunity count attainment'), dimension: 'opportunities', metric: totals.opportunities, format: String },
    { label: text('商机金额达成率', 'Opportunity amount attainment'), dimension: 'opportunities', metric: amountOf(totals.opportunities), format: formatMoney },
  ] as const
  return <Stack gap="xs">
    <div className={classes.summary}>
      {stats.map(({ label, dimension, metric, format }) => {
        const rate = percent(metric)
        return <Stack gap="xs" key={label} role="group" aria-label={label} className={open && classes.clickable}>
          <Text size="sm" c="dimmed" component="div">
            <DrillLabel label={label} returnTo={returnTo} open={open && ((trigger) => open(dimension, trigger, label))} />
          </Text>
          <Group justify="space-between" gap="xs" align="baseline">
            <Text fz={26} fw={650} lh={1.25}>{rateText(rate)}</Text>
            <Text size="sm">{format(metric.count)} <Text span inherit c="dimmed">/ {format(metric.goal)}</Text></Text>
          </Group>
          {rate !== null && <Progress value={Math.min(rate, 100)} size={6} aria-label={label} />}
        </Stack>
      })}
    </div>
    <Text size="sm" c="dimmed">{totals.channels
      ? text('任务执行率按项目推进、渠道跟进和其他工作的完成项数占计划项数计算。', 'Task execution counts completed projects, channels and other tasks against planned items.')
      : text('无渠道权限，任务执行率只统计项目推进和其他工作。', 'Channel data is restricted. Execution includes only projects and other tasks.')}
      {group && text(' 仅汇总已填写的计划。', ' Only filled plans are included.')}
    </Text>
  </Stack>
}

function useIndicators(channels: boolean) {
  const text = useMarketText()
  const columns: { title: string; dimension: keyof Metrics; value: (m: Metrics) => Counts; money?: boolean }[] = [
    { title: text('商机数量', 'New opportunities'), dimension: 'opportunities', value: (m) => m.opportunities },
    { title: text('商机金额', 'Opportunity amount'), dimension: 'opportunities', value: (m) => amountOf(m.opportunities), money: true },
    { title: text('项目推进', 'Project follow-ups'), dimension: 'projects', value: (m) => m.projects },
    { title: text('推进项目金额', 'Project amount'), dimension: 'projects', value: (m) => amountOf(m.projects), money: true },
  ]
  if (channels) columns.push({ title: text('渠道跟进', 'Channel follow-ups'), dimension: 'channels', value: (m) => m.channels! })
  columns.push({ title: text('其他工作', 'Other tasks'), dimension: 'tasks', value: (m) => m.tasks })
  return columns
}

function PersonalTable({ totals, weekly, open, returnTo }: { totals: Metrics; weekly: boolean; open: OpenMetric; returnTo?: string }) {
  const text = useMarketText()
  const columns = useIndicators(Boolean(totals.channels))
  const goal = text('目标', 'Target')
  const actual = text('已完成', 'Actual')
  const remaining = text('距目标还差', 'Remaining')
  const rate = text('完成率', 'Attainment')
  return <div className={table.regular}>
    <Table className={classes.table} withRowBorders={false} layout="fixed" horizontalSpacing="md" verticalSpacing="sm"
      aria-label={weekly ? text('周计划完成情况', 'Weekly progress') : text('月计划完成情况', 'Monthly progress')}>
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
        return <Table.Tr key={column.title} className={classes.clickable}>
          <Table.Td className={table.full} fw={600}>
            <DrillLabel label={column.title} returnTo={returnTo} open={(trigger) => open(column.dimension, trigger, column.title)} />
          </Table.Td>
          <Table.Td data-label={goal} ta="right">{format(metric.goal)}</Table.Td>
          <Table.Td data-label={actual} ta="right">{format(metric.count)}</Table.Td>
          <Table.Td data-label={remaining} ta="right">{metric.goal ? format(Math.max(0, metric.goal - metric.count)) : '—'}</Table.Td>
          <Table.Td data-label={rate}><Rate metric={metric} label={`${column.title} · ${rate}`} /></Table.Td>
        </Table.Tr>
      })}</Table.Tbody>
    </Table>
  </div>
}

const pageSize = 20
type Display = { mode: string; setMode: (mode: string) => void; totals: Metrics | null }

function MemberTable({ items, totals, channels, mode, setMode, open, openMember }: Display & {
  items: Member[]; channels: boolean; open?: OpenMetric; openMember?: OpenMember
}) {
  const text = useMarketText()
  const [page, setPage] = useState(1)
  const current = Math.min(page, Math.max(1, Math.ceil(items.length / pageSize)))
  const columns = useIndicators(channels)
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
        return cell(column.title, column.dimension, !metric ? '—' : mode === 'rates' ? rateText(percent(metric)) : column.money ? <>
          {formatMoney(metric.count)}
          <Text span display="block" size="xs" c="dimmed">{text('目标', 'Target')} {formatMoney(metric.goal)}</Text>
        </> : <>{metric.count} <Text span inherit c="dimmed">/ {metric.goal}</Text></>)
      })}
      {cell(executionLabel, 'execution', <Text span size="sm" fw={600}>{metrics ? rateText(percent(execution(metrics))) : '—'}</Text>)}
    </>
  }
  return <Stack gap="sm">
    <Group justify="space-between">
      <Title order={3} size="md">{title}</Title>
      <SegmentedControl aria-label={text('明细显示方式', 'Display mode')} value={mode} onChange={setMode} data={[
        { value: 'values', label: text('完成 / 目标', 'Actual / target') }, { value: 'rates', label: text('百分比', 'Percentage') },
      ]} />
    </Group>
    <div className={table.wide}>
      <Table className={classes.table} layout="fixed" horizontalSpacing="sm" verticalSpacing="sm" withRowBorders={false} aria-label={title}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w="15%">{text('成员', 'Member')}</Table.Th>
          <Table.Th scope="col" w="9%">{text('计划状态', 'Status')}</Table.Th>
          {columns.map((column) => <Table.Th scope="col" key={column.title} w={column.money ? '16%' : undefined}>{column.title}</Table.Th>)}
          <Table.Th scope="col">{executionLabel}</Table.Th>
        </Table.Tr></Table.Thead>
        <Table.Tbody>
          <Table.Tr className={classes.total}><Table.Td colSpan={2} className={table.full}>{text('合计', 'Total')}</Table.Td>{cells(totals, true)}</Table.Tr>
          {items.slice((current - 1) * pageSize, current * pageSize).map((member) => <Table.Tr key={member.userId} className={openMember && classes.clickable}>
            <Table.Td fw={500}><DrillLabel label={member.name} open={openMember && ((trigger) => openMember(member.userId, trigger))} /></Table.Td>
            <Table.Td><Badge color={member.status === 'filled' ? 'teal' : member.status === 'pending' ? 'orange' : 'gray'} variant="light">{status[member.status]}</Badge></Table.Td>
            {cells(member.metrics)}
          </Table.Tr>)}
        </Table.Tbody>
      </Table>
    </div>
    <ListFooter page={current} pageSize={pageSize} total={items.length} onPageChange={setPage}>
      {text(`共 ${items.length} 人`, `${items.length} members`)}
    </ListFooter>
  </Stack>
}

export function BoardResults({ data, view, group, userId, onDenied, totals, mode, setMode }: Display & {
  data: BoardResponse; view: BoardView; group?: { id: string; name: string }; userId: string; onDenied: () => void
}) {
  const text = useMarketText()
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
    requestAnimationFrame(() => selection?.trigger.focus({ preventScroll: true }))
  }
  function closeDetail() {
    setDetail(undefined)
    if (!selection) requestAnimationFrame(() => detail?.trigger.focus({ preventScroll: true }))
  }
  if (!data.items.length) return <Empty appearance="panel" title={text('当前范围没有成员', 'No members in this scope')} />
  const missing = data.items[0].status === 'missing'
  const action = <Button component={Link} variant={missing ? 'filled' : 'light'} h={40} to={entryPath('/marketing', data, missing)}
    leftSection={missing && <Icon path={mdiPlus} size={0.8} aria-hidden="true" />}
    rightSection={!missing && <Icon path={mdiArrowRight} size={0.8} aria-hidden="true" />}>
    {missing ? weekly ? text('新建周计划', 'New weekly plan') : text('新建月计划', 'New monthly plan')
      : !totals ? text('填写计划', 'Fill in plan') : text('查看计划', 'View plan')}
  </Button>
  if (personal && !totals) return <Empty appearance="panel" iconSize={2} mdiPath={weekly ? mdiCalendarWeekOutline : mdiCalendarMonthOutline}
    title={missing ? weekly ? text('这一周还没有计划', 'No plan for this week') : text('这个月还没有计划', 'No plan for this month')
      : text('计划待填写', 'Plan not filled in')}
    description={text('填写目标和工作安排后，即可查看执行进度。', 'Fill in your goals and tasks to see progress.')} action={action} />
  return <Stack gap="lg">
    {personal && <Group justify="space-between">
      <Title order={2} size="lg">{text('我的计划', 'My plan')}</Title>
      {action}
    </Group>}
    {totals && <Summary totals={totals} group={!personal} open={drill} />}
    {personal && totals ? <PersonalTable totals={totals} weekly={weekly} open={open} />
      : <MemberTable items={data.items} totals={totals} channels={data.canUseChannels} mode={mode} setMode={setMode}
          open={drill} openMember={group && ((id, trigger) => setSelection({ id, trigger }))} />}
    {member && group && <DraggableModal opened title={text(`${member.name} · 个人看板`, `${member.name} · Personal board`)}
      size="min(68rem, 86vw)" onClose={closeMember} returnFocus={false} trapFocus={!detail}
      closeOnClickOutside={!detail} closeOnEscape={!detail} attributes={{ content: { inert: !!detail || undefined } }}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">{group.name} · {data.start} – {data.end}</Text>
        {member.metrics ? <>
          <Summary totals={member.metrics} group={false} open={open} returnTo={selection?.returnTo} />
          <PersonalTable totals={member.metrics} weekly={weekly} open={open} returnTo={selection?.returnTo} />
        </> : <Empty appearance="panel" title={member.status === 'missing' ? text('本期未创建计划', 'No plan for this period')
          : text('计划待填写', 'Plan not filled in')} />}
      </Stack>
    </DraggableModal>}
    {detail && (personal || group) && <BoardDetails period={data} dimension={detail.dimension} userId={userId}
      target={group ? { scope: 'team', groupId: group.id, memberId: selection?.id } : { scope: 'personal' }}
      name={member?.name ?? group?.name ?? data.items[0].name} canUseChannels={data.canUseChannels} close={closeDetail} onDenied={onDenied} />}
  </Stack>
}
