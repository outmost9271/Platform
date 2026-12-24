import { Badge, ScrollArea, SegmentedControl, Stack, Table, Text, getDefaultZIndex } from '@mantine/core'
import { useState } from 'react'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { ListFooter } from '@Shared/ui/ListFooter'
import { SearchInput } from '@Shared/ui/SearchInput'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { readPhase } from '@Shared/utils/readPhase'
import { detailQuery } from '../api/marketingPlansApi'
import { isAmountKind, type BoardDetail, type DetailKind, type DetailResponse, type DetailScope } from '../model/board'
import type { Period } from '../model/plans'
import { useBoardRead } from '../hooks/useBoardRead'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { useBoardTaskNotes } from './BoardExecution'
import { usePlanGroups } from './PlanGroup'

const pageSize = 20

function DetailTable({ items, dimension, title }: { items: BoardDetail[]; dimension: DetailKind; title: string }) {
  const text = useBilingualText()
  const { boardMoney, grossProfitMoney } = usePlanLabels()
  const amounts = isAmountKind(dimension)
  const project = amounts || dimension === 'projects'
  const execution = dimension === 'execution'
  const subject = project ? text('项目名称 / 编号', 'Project / Code') : execution ? text('工作内容', 'Work item') : text('客户名称', 'Customer')
  const customer = text('关联客户', 'Customer')
  const member = amounts ? text('负责销售', 'Owner') : text('计划成员', 'Member')
  const date = dimension === 'opportunities' ? text('新建日期', 'Created')
    : amounts ? text('完结日期', 'Closed') : text('最近跟进', 'Last follow-up')
  const money = dimension === 'grossProfit' ? text('实际毛利', 'Gross profit')
    : dimension === 'performance' ? text('赢单金额（含税）', 'Won amount (incl. tax)') : text('商机金额', 'Opportunity amount')
  const status = text('执行状态', 'Status')
  const groups = usePlanGroups()
  function caption(item: BoardDetail) {
    const code = item.type !== 'breakthroughs' && item.code
    const value = [execution && !('amount' in item) && groups[item.type].label, code].filter(Boolean).join(' · ')
    return value && <Text size="xs" c="dimmed">{value}</Text>
  }
  return <div className={table.wide}>
    <BusinessTable stickyHeader layout="fixed" horizontalSpacing="sm" tabularNums aria-label={title}>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col">{subject}</Table.Th>
        {project && <Table.Th scope="col" w="22%">{customer}</Table.Th>}
        <Table.Th scope="col" w="18%">{member}</Table.Th>
        <Table.Th scope="col" w={126}>{date}</Table.Th>
        {amounts ? <Table.Th scope="col" w={165} ta="right">{money}</Table.Th>
          : <Table.Th scope="col" w={112}>{status}</Table.Th>}
      </Table.Tr></Table.Thead>
      <Table.Tbody>{items.map((item, index) => <Table.Tr key={`${item.userId}/${item.type}/${item.id}/${index}`}>
        <Table.Td className={table.full}>
          <Text size="sm" fw={500}>{item.name}</Text>
          {caption(item)}
        </Table.Td>
        {project && <Table.Td data-label={customer}>{item.customerName || '—'}</Table.Td>}
        <Table.Td data-label={member}>{item.userName}</Table.Td>
        <Table.Td data-label={date}>{item.date ?? '—'}</Table.Td>
        {'amount' in item ? <Table.Td data-label={money} ta="right" c={item.amount < 0 ? 'var(--mantine-color-error)' : undefined}>
          {item.type === 'grossProfit' ? grossProfitMoney(item.amount) : boardMoney(item.amount)}
        </Table.Td>
          : <Table.Td data-label={status}>
            <Badge variant="light" color={item.completed ? 'teal' : 'gray'}>
              {item.completed ? text('已完成', 'Done') : text('未完成', 'Open')}
            </Badge>
          </Table.Td>}
      </Table.Tr>)}</Table.Tbody>
    </BusinessTable>
  </div>
}

function Records({ data, title }: { data: DetailResponse; title: string }) {
  const text = useBilingualText()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(1)
  const term = search.trim().toLowerCase()
  const items = data.items.filter((item) => {
    if (filter !== 'all' && item.completed !== (filter === 'done')) return false
    if (!term) return true
    const fields = item.type === 'breakthroughs' ? [item.name, item.userName] : [item.name, item.code, item.customerName, item.userName]
    return fields.some((value) => value?.toLowerCase().includes(term))
  })
  const amounts = isAmountKind(data.dimension)
  // Keep the server order within each status, and surface open work even across page boundaries.
  if (!amounts && filter === 'all') items.sort((a, b) => Number(a.completed) - Number(b.completed))
  const current = Math.min(page, Math.max(1, Math.ceil(items.length / pageSize)))
  const breakthroughs = data.dimension === 'breakthroughs'
  const notes = useBoardTaskNotes()
  const searchLabel = breakthroughs ? text('搜索客户或成员', 'Search customer or member')
    : text('搜索项目、编号、客户或成员', 'Search project, code, customer or member')
  const { boardMoney, grossProfitMoney } = usePlanLabels()
  const format = data.dimension === 'grossProfit' ? grossProfitMoney : boardMoney
  const amount = amounts ? format(items.reduce((sum, item) => sum + ('amount' in item ? Math.round(item.amount * 100) : 0), 0) / 100) : null
  const completed = amounts ? 0 : items.filter((item) => item.completed).length
  const total = !amounts ? text(`已完成 ${completed} / ${items.length} 项`, `Completed ${completed} / ${items.length}`)
    : data.dimension === 'grossProfit' ? text(`赢单 ${items.length} 个 · 毛利合计 ${amount}`, `${items.length} wins · Gross profit ${amount}`)
    : data.dimension === 'performance' ? text(`赢单 ${items.length} 个 · 业绩合计 ${amount}`, `${items.length} wins · Sales ${amount}`)
    : data.kind === 'week' ? text(`商机 ${items.length} 个 · 金额合计 ${amount}`, `${items.length} opportunities · ${amount}`)
    : text(`金额合计 ${amount}`, `Total amount: ${amount}`)
  function changeSearch(next: string) { setPage(1); setSearch(next) }
  if (!data.items.length) return <Empty appearance="panel" title={text('本期暂无关联记录', 'No records for this period')} />
  return <Stack gap="sm">
    {!amounts && (['projects', 'breakthroughs'] as const).map((type) => data.items.some((item) => item.type === type)
      && <Text key={type} size="sm" c="dimmed">{notes[type]}</Text>)}
    <WorkspaceToolbar>
      <SearchInput w={330} maw="100%" value={search} onChange={(event) => changeSearch(event.currentTarget.value)}
        placeholder={searchLabel}
        data-mantine-stop-propagation={search ? 'true' : undefined}
        onKeyDown={(event) => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) changeSearch('') }} />
      {!amounts && <SegmentedControl h="var(--app-toolbar-field-size)" aria-label={text('执行状态', 'Status')} value={filter}
        onChange={(value) => { setPage(1); setFilter(value) }} data={[
          { value: 'all', label: text('全部', 'All') }, { value: 'done', label: text('已完成', 'Done') }, { value: 'open', label: text('未完成', 'Open') },
        ]} />}
      {items.length > 0 && <Text size="sm" fw={600} ms="auto">{total}</Text>}
    </WorkspaceToolbar>
    {items.length ? <>
      <ScrollArea.Autosize key={`${current}/${filter}/${term}`} mah="clamp(11rem, 100dvh - 20rem, 34rem)" scrollbarSize={5} offsetScrollbars="y">
        <DetailTable items={items.slice((current - 1) * pageSize, current * pageSize)} dimension={data.dimension} title={title} />
      </ScrollArea.Autosize>
      <ListFooter appearance="compact" total={items.length} page={current} pageSize={pageSize} onPageChange={setPage}>
        {text(`共 ${items.length} 条`, `${items.length} records`)}
      </ListFooter>
    </> : <Empty appearance="panel" title={text('没有符合条件的记录', 'No matching records')} />}
  </Stack>
}

type DetailProps = {
  period: Period; target: DetailScope; dimension: DetailKind; userId: string; canUseChannels: boolean; onDenied: () => void
}

/** The same read-only records are used by a member's work list and by metric drill-downs. */
export function BoardRecords({ period, target, dimension, userId, canUseChannels, onDenied, title }: DetailProps & { title: string }) {
  const url = detailQuery(period, target, dimension)
  const { data, error, mutate, isValidating } = useBoardRead<DetailResponse>(url, userId, canUseChannels, { onDenied })
  const phase = readPhase({ hasData: !!data, empty: data?.items.length === 0, error, validating: isValidating })
  return <>
    {error && <ReadError error={error} retry={() => void mutate()} loading={isValidating} />}
    {phase === 'pending' && <WorkspacePending />}
    {data && <Records data={data} title={title} />}
  </>
}

export function BoardDetails({ name, close, ...props }: DetailProps & { name: string; close: () => void }) {
  const { period, target, dimension } = props
  const text = useBilingualText()
  const title = {
    opportunities: period.kind === 'week' ? text('商机明细', 'Opportunity details') : text('商机金额明细', 'Opportunity amount details'),
    performance: text('业绩完成明细', 'Won sales details'),
    grossProfit: text('实际毛利明细', 'Gross profit details'),
    projects: text('项目推进明细', 'Project progress'),
    breakthroughs: text('关键人突破明细', 'Key person breakthrough details'), execution: text('任务执行明细', 'Task execution'),
  }[dimension]
  return <DraggableModal opened title={title} size="min(75rem, 90vw)" returnFocus={false} onClose={close}
    zIndex={getDefaultZIndex('modal') + 1} overlayProps={target.scope === 'team' && target.memberId ? { backgroundOpacity: 0.25 } : undefined}>
    <Stack gap="sm">
      <Text size="sm" c="dimmed" style={{ overflowWrap: 'anywhere' }}>{name} · {period.start} – {period.end}</Text>
      {dimension === 'opportunities' && period.kind === 'week' && <Text size="sm" c="dimmed">
        {text('实际商机按本周新建项目统计，目标金额为周计划中各项商机金额之和。',
          'Actuals come from new projects this week. The target is the sum of planned opportunity amounts.')}
      </Text>}
      {dimension === 'grossProfit' && <Text size="sm" c="dimmed">
        {text('只统计本期已完结的赢单项目。实际毛利为生效报价的含税总额减去同一张报价的含税采购成本。',
          'For projects closed as won this period, gross profit is the approved quote total less its purchase cost, both including tax.')}
      </Text>}
      <BoardRecords {...props} title={title} />
    </Stack>
  </DraggableModal>
}
