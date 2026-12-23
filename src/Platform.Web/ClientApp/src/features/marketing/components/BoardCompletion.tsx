import { ActionIcon, Badge, Button, Group, Progress, ScrollArea, SegmentedControl, Stack, Table, Text, Title, Tooltip, getDefaultZIndex } from '@mantine/core'
import { mdiArrowTopRight, mdiInformationOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { AppSelect } from '@Shared/ui/AppSelect'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import { MetricSymbol } from '@Shared/ui/MetricDisplay'
import { SearchInput } from '@Shared/ui/SearchInput'
import { toBusinessDate } from '@Shared/utils/businessDate'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { boardRateText, type PlanState } from '../model/board'
import { boardStatus, categories, filterWork, workTotals, type WorkFilter, type WorkItem, type WorkSelection } from '../model/completion'
import { deadline } from '../model/planStatus'
import type { Period } from '../model/plans'
import { dimensions, usePlanGroups } from './PlanGroup'
import classes from '../Board.module.css'

function useWorkLabels() {
  const text = useBilingualText()
  return {
    groups: usePlanGroups(),
    categories: {
      unmatched: text('未匹配项目', 'Unmatched'), adjust: text('调整计划', 'Plan adjusted'), stop: text('不在跟进', 'Follow-up stopped'),
      noFollowUp: text('本期未跟进', 'No follow-up'), stageBehind: text('阶段未达标', 'Stage not reached'),
      missingProject: text('项目失效', 'Project unavailable'), noBreakthrough: text('尚未突破', 'Not reached'),
      partialBreakthrough: text('部分突破', 'Partially reached'),
    },
    status: {
      all: text('总数', 'Total'), done: text('已完成', 'Completed'), open: text('未完成', 'Incomplete'),
      explained: text('已说明', 'Explained'), needed: text('待说明', 'Needs explanation'),
    },
    type: text('工作类别', 'Category'), reason: text('未完成分类', 'Reason'), rate: text('完成率', 'Completion rate'),
  }
}

export function BoardStatus({ plan, period, today, compact }: {
  plan: PlanState; period: Period; today: string; compact?: boolean
}) {
  const text = useBilingualText()
  const status = boardStatus(plan, period, today)
  const [label, color] = {
    missing: [text('未创建', 'Not created'), 'gray'], pending: [text('待制定', 'Not planned'), 'orange'],
    future: [text('未开始', 'Upcoming'), 'gray'], active: [text('执行中', 'Active'), undefined],
    due: [text('待复盘', 'Review due'), 'orange'], overdue: [text('逾期未复盘', 'Overdue'), 'red'], reviewed: [text('已复盘', 'Reviewed'), 'teal'],
  }[status]
  return <>
    <Badge variant="light" color={color}>{label}</Badge>
    {!compact && plan.metrics && <Text size="sm" c="dimmed">{plan.reviewedAt == null
      ? `${text('复盘截止', 'Review by')} ${deadline(period)}` : toBusinessDate(plan.reviewedAt)}</Text>}
  </>
}

export type OpenWork = (selection: WorkSelection, trigger: HTMLButtonElement) => void
const filters = ['all', 'done', 'open', 'explained', 'needed'] as const

export function BoardCompletion({ items, period, open, member }: {
  items: WorkItem[]; period: Period; open: OpenWork; member?: boolean
}) {
  const text = useBilingualText()
  const labels = useWorkLabels()
  const title = text('计划完成统计', 'Plan completion')
  const total = workTotals(items)
  const note = text('按本期计划工作项逐项统计，已复盘不等于已完成。项目推进需本期已跟进且阶段达标，关键人突破需全部指定联系人达成。',
    'A review does not complete a work item. Project progress needs a follow-up and the target stage. All selected contacts must be reached.')
    + (period.kind === 'week' ? text('商机工作按复盘匹配的项目计算，不按实际新增项目数计算。调整计划、不在跟进均属未完成。',
      ' Planned opportunities count only when matched during review. Adjusted or stopped work remains incomplete.') : '')
  return <Stack component="section" aria-label={title} gap="sm" miw={0}>
    <Group gap={6}>
      <Title order={member ? 3 : 2} fz="lg" fw={600}>{title}</Title>
      <Tooltip label={note} multiline w={340} events={{ hover: true, focus: true, touch: true }}>
        <ActionIcon variant="light" aria-label={text('计划完成统计说明', 'About completion')} aria-description={note}>
          <Icon path={mdiInformationOutline} size={0.8} aria-hidden />
        </ActionIcon>
      </Tooltip>
      {period.kind === 'week' && <Text size="sm" c="dimmed">{text('商机按复盘匹配统计', 'Opportunities use review matches')}</Text>}
    </Group>
    {!items.length ? <Empty appearance="compact" title={text('本期没有计划工作项', 'No work items planned for this period')} /> : <div className={classes.completion}>
      <div className={classes.totals}>
        <div className={classes.completionRate}>
          <Text span size="sm" c="dimmed">{labels.rate}</Text><strong>{boardRateText(total.rate)}</strong>
        </div>
        <Progress className={classes.completionMeter} value={total.rate ?? 0} size={7} bg="var(--app-list-pressed)"
          color="var(--app-measure)" aria-hidden />
        {filters.map((key) => <Button key={key} type="button" variant="light" aria-haspopup="dialog"
          className={classes.count} classNames={{ label: classes.countLabel }} data-count={key}
          color={key === 'needed' && total[key] > 0 ? 'orange' : undefined}
          aria-label={text(`查看${labels.status[key]}明细，${total[key]} 项`, `View ${labels.status[key]}: ${total[key]}`)}
          onClick={(event) => open({ status: key }, event.currentTarget)}>
          <span>{labels.status[key]}</span>
          <strong>{total[key]}</strong>
          {key === 'all' && <Icon path={mdiArrowTopRight} size={0.68} aria-hidden />}
        </Button>)}
      </div>
      <div className={table.wide}>
        <BusinessTable variant="metrics" layout="fixed" horizontalSpacing="sm" className={classes.categoryTable}
          aria-label={text('分类完成情况', 'Completion by category')}>
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" w="16%">{labels.type}</Table.Th>
            {filters.slice(0, 3).map((key) => <Table.Th key={key} scope="col" ta="right" w="8%">{labels.status[key]}</Table.Th>)}
            <Table.Th scope="col" w="20%" ta="right">{labels.rate}</Table.Th>
            <Table.Th scope="col">{labels.reason}</Table.Th>
            <Table.Th scope="col" ta="right" w="9%">{labels.status.needed}</Table.Th>
          </Table.Tr></Table.Thead>
          <Table.Tbody>{dimensions.filter((type) => period.kind === 'week' || type !== 'opportunities').map((type) => {
            const { label, icon } = labels.groups[type]
            const row = workTotals(items.filter((item) => item.type === type))
            return <Table.Tr key={type}>
              <Table.Td className={table.full}><Group gap="xs" wrap="nowrap">
                <MetricSymbol icon={icon} />
                {row.all ? <TableTrigger onClick={(event) => open({ type, status: 'all' }, event.currentTarget)}>{label}</TableTrigger> : label}
              </Group></Table.Td>
              {filters.slice(0, 3).map((key) => <Table.Td key={key} data-label={labels.status[key]} ta="right">{row[key]}</Table.Td>)}
              <Table.Td data-label={labels.rate}><Group wrap="nowrap" justify="flex-end" gap="xs">
                {row.rate !== null && <Progress color="var(--app-measure)" flex={1} size={5} value={row.rate} aria-label={`${label} · ${labels.rate}`} bg="var(--app-list-pressed)" />}
                <Text span inherit ta="right" miw="4rem">{boardRateText(row.rate)}</Text>
              </Group></Table.Td>
              <Table.Td data-label={labels.reason}>
                <div className={classes.reasons}>{row.counts.size ? categories.filter((category) => row.counts.has(category))
                  .map((category) => <span key={category}>{labels.categories[category]} <b>{row.counts.get(category)}</b></span>) : '—'}</div>
              </Table.Td>
              <Table.Td ta="right" data-label={labels.status.needed}>{row.needed}</Table.Td>
            </Table.Tr>
          })}</Table.Tbody>
        </BusinessTable>
      </div>
    </div>}
  </Stack>
}

export function CompletionDetails({ items, initial, period, name, close, nested }: {
  items: WorkItem[]; initial: WorkSelection; period: Period; name: string; close: () => void; nested: boolean
}) {
  const text = useBilingualText()
  const labels = useWorkLabels()
  const [status, setStatus] = useState(initial.status)
  const [category, setCategory] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const title = initial.type ? text(`${labels.groups[initial.type].label} · 计划完成明细`, `${labels.groups[initial.type].label} · Completion`)
    : text('计划完成明细', 'Completion details')
  const source = initial.type ? items.filter((item) => item.type === initial.type) : items
  const totals = workTotals(source)
  const options = workTotals(filterWork(source, { status }, null, ''))
  const rows = filterWork(source, { status }, category, search)
  const pageSize = 20
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)))
  const subject = text('项目 / 客户', 'Project / Customer')
  const owner = text('计划成员', 'Member')
  const date = text('业务日期', 'Business date')
  const state = text('完成状态', 'Status')
  return <DraggableModal opened title={title} size="min(76rem, 90vw)" returnFocus={false} onClose={close}
    zIndex={getDefaultZIndex('modal') + 1} overlayProps={nested ? { backgroundOpacity: 0.25 } : undefined}>
    <Stack gap="sm" miw={0}>
      <Text size="sm" c="dimmed">{name} · {period.start} – {period.end}</Text>
      <WorkspaceToolbar>
        <SegmentedControl<WorkFilter> aria-label={state} value={status} h="var(--app-toolbar-field-size)"
          data={filters.map((value) => ({ value, label: `${value === 'all' ? text('全部', 'All') : labels.status[value]} ${totals[value]}` }))}
          onChange={(next) => { setStatus(next); setCategory(null); setPage(1) }} />
        <AppSelect appearance="toolbar" filterActive={Boolean(category)} w={180}
          aria-label={labels.reason} placeholder={labels.reason} clearable value={category}
          data={categories.filter((value) => options.counts.has(value)).map((value) => ({ value, label: `${labels.categories[value]} ${options.counts.get(value)}` }))}
          disabled={!options.open} onChange={(value) => { setCategory(value); setPage(1) }} />
        <SearchInput w={258} value={search} placeholder={text('搜索项目、客户或成员', 'Project, customer or member')}
          data-mantine-stop-propagation={search ? 'true' : undefined} onChange={(event) => { setSearch(event.currentTarget.value); setPage(1) }}
          onKeyDown={(event) => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) setSearch('') }} />
      </WorkspaceToolbar>
      {rows.length ? <>
        <ScrollArea.Autosize key={`${current}/${status}/${category}/${search}`} mah="clamp(11rem, 100dvh - 20rem, 34rem)" offsetScrollbars="y" scrollbarSize={5}>
          <div className={table.wide}>
            <BusinessTable stickyHeader layout="fixed" aria-label={title}>
              <Table.Thead><Table.Tr>
                <Table.Th scope="col" w="15%">{labels.type}</Table.Th><Table.Th scope="col">{subject}</Table.Th>
                <Table.Th scope="col" w="18%">{owner}</Table.Th><Table.Th scope="col" w={134}>{date}</Table.Th>
                <Table.Th scope="col" w="15%">{labels.reason}</Table.Th><Table.Th scope="col" w={180}>{state}</Table.Th>
              </Table.Tr></Table.Thead>
              <Table.Tbody>{rows.slice((current - 1) * pageSize, current * pageSize).map((item) => <Table.Tr key={`${item.userId}/${item.type}/${item.index}`}>
                <Table.Td data-label={labels.type}>{labels.groups[item.type].label} · {item.index + 1}</Table.Td>
                <Table.Td className={table.full}>{item.name}{item.customerName && <Text size="xs" c="dimmed">{item.customerName}</Text>}</Table.Td>
                <Table.Td data-label={owner}>{item.userName}</Table.Td><Table.Td data-label={date}>{item.date ?? '—'}</Table.Td>
                <Table.Td data-label={labels.reason}>{item.category ? labels.categories[item.category] : '—'}</Table.Td>
                <Table.Td data-label={state}><Badge variant="light" color={item.completed ? 'teal' : item.explained ? 'gray' : 'orange'}>
                  {item.completed ? labels.status.done : `${labels.status.open} · ${item.explained ? labels.status.explained : labels.status.needed}`}
                </Badge></Table.Td>
              </Table.Tr>)}</Table.Tbody>
            </BusinessTable>
          </div>
        </ScrollArea.Autosize>
        <ListFooter appearance="compact" page={current} pageSize={pageSize} total={rows.length} onPageChange={setPage}>
          {text(`共 ${rows.length} 项`, `${rows.length} items`)}
        </ListFooter>
      </> : <Empty appearance="panel" title={text('没有符合条件的记录', 'No matching records')} />}
    </Stack>
  </DraggableModal>
}
