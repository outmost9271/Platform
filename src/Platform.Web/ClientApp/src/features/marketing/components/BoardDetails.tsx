import { Badge, ScrollArea, SegmentedControl, Stack, Table, Text, getDefaultZIndex } from '@mantine/core'
import { useState } from 'react'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { formatMoney } from '@Shared/utils/currency'
import { ListFooter } from '@Shared/ui/ListFooter'
import { SearchInput } from '@Shared/ui/SearchInput'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { readPhase } from '@Shared/utils/readPhase'
import { detailQuery } from '../api/marketingPlansApi'
import type { BoardDetail, DetailKind, DetailResponse, DetailScope } from '../model/board'
import type { Period } from '../model/plans'
import { useBoardRead } from '../hooks/useBoardRead'
import { usePlanGroups } from './PlanGroup'

const pageSize = 20

function DetailTable({ items, dimension, title }: { items: BoardDetail[]; dimension: DetailKind; title: string }) {
  const text = useBilingualText()
  const amounts = dimension === 'opportunities' || dimension === 'performance'
  const project = amounts || dimension === 'projects'
  const execution = dimension === 'execution'
  const subject = project ? text('项目名称 / 编号', 'Project / Code') : execution ? text('工作内容', 'Work item') : text('客户名称', 'Customer')
  const customer = text('关联客户', 'Customer')
  const member = amounts ? text('负责销售', 'Owner') : text('计划成员', 'Member')
  const date = dimension === 'performance' ? text('完结日期', 'Closed')
    : dimension === 'opportunities' ? text('新建日期', 'Created') : text('最近跟进', 'Last follow-up')
  const money = dimension === 'performance' ? text('赢单金额（含税）', 'Won amount (incl. tax)') : text('商机金额', 'Opportunity amount')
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
        {'amount' in item ? <Table.Td data-label={money} ta="right">{formatMoney(item.amount)}</Table.Td>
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
  const amounts = data.dimension === 'opportunities' || data.dimension === 'performance'
  // Keep the server order within each status, and surface open work even across page boundaries.
  if (!amounts && filter === 'all') items.sort((a, b) => Number(a.completed) - Number(b.completed))
  const current = Math.min(page, Math.max(1, Math.ceil(items.length / pageSize)))
  const breakthroughs = data.dimension === 'breakthroughs'
  const showCoverageNote = breakthroughs || (data.dimension === 'execution' && data.items.some((item) => item.type === 'breakthroughs'))
  const searchLabel = breakthroughs ? text('搜索客户或成员', 'Search customer or member')
    : text('搜索项目、编号、客户或成员', 'Search project, code, customer or member')
  const amount = amounts ? formatMoney(items.reduce((sum, item) => sum + ('amount' in item ? Math.round(item.amount * 100) : 0), 0) / 100) : null
  const completed = amounts ? 0 : items.filter((item) => item.completed).length
  const total = !amounts ? text(`已完成 ${completed} / ${items.length} 项`, `Completed ${completed} / ${items.length}`)
    : data.dimension === 'performance' ? text(`赢单 ${items.length} 个 · 业绩合计 ${amount}`, `${items.length} wins · Sales ${amount}`)
    : data.kind === 'week' ? text(`商机 ${items.length} 个 · 金额合计 ${amount}`, `${items.length} opportunities · ${amount}`)
    : text(`金额合计 ${amount}`, `Total amount: ${amount}`)
  function changeSearch(next: string) { setPage(1); setSearch(next) }
  if (!data.items.length) return <Empty appearance="panel" title={text('本期暂无关联记录', 'No records for this period')} />
  return <Stack gap="sm">
    {showCoverageNote && <Text size="sm" c="dimmed">
      {text('同一客户本周的「关键人突破」跟进覆盖全部选定联系人后，才计为完成。',
        'A breakthrough is complete when this week’s key person follow-ups cover all selected contacts for that customer.')}
    </Text>}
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
  const { data, error, mutate, isValidating } = useBoardRead<DetailResponse>(url, userId, canUseChannels, onDenied)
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
    projects: text('项目推进明细', 'Project progress'),
    breakthroughs: text('关键人突破明细', 'Key person breakthrough details'), execution: text('任务执行明细', 'Task execution'),
  }[dimension]
  return <DraggableModal opened title={title} size="min(75rem, 90vw)" returnFocus={false} onClose={close}
    zIndex={getDefaultZIndex('modal') + 1} overlayProps={target.scope === 'team' && target.memberId ? { backgroundOpacity: 0.25 } : undefined}>
    <Stack gap="sm">
      <Text size="sm" c="dimmed" style={{ overflowWrap: 'anywhere' }}>{name} · {period.start} – {period.end}</Text>
      {dimension === 'opportunities' && period.kind === 'week' && <Text size="sm" c="dimmed">
        {text('明细只列出本周新建的商机。数量目标按计划条目数计算，金额占比按周一所属月的商机目标计算。',
          'Only opportunities created this week are listed. The count target comes from planned items. The amount is compared with the opportunity target for the month containing Monday.')}
        {target.scope === 'team' && !target.memberId && text('全组的周实际和月目标均只汇总已填写周计划的成员。',
          ' The group total uses only members with filled weekly plans for both weekly actuals and monthly targets.')}
      </Text>}
      <BoardRecords {...props} title={title} />
    </Stack>
  </DraggableModal>
}
