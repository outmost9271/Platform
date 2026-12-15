import { Badge, Group, ScrollArea, SegmentedControl, Stack, Table, Text, getDefaultZIndex } from '@mantine/core'
import { useState } from 'react'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { MarketPending, ReadError, useMarketText } from '@Components/projects/market'
import { formatMoney } from '@Components/projects/projectApi'
import { ListFooter } from '@Components/ui/ListFooter'
import { SearchInput } from '@Components/ui/SearchInput'
import table from '@Styles/ResponsiveTable.module.css'
import { readPhase } from '@Utils/readPhase'
import { detailQuery, type BoardDetail, type DetailKind, type DetailResponse, type DetailScope } from './board'
import type { Period } from './plans'
import { useBoardRead } from './useBoardRead'
import classes from './Board.module.css'

const pageSize = 20

function DetailTable({ items, dimension, title }: { items: BoardDetail[]; dimension: DetailKind; title: string }) {
  const text = useMarketText()
  const opportunities = dimension === 'opportunities'
  const project = opportunities || dimension === 'projects'
  const execution = dimension === 'execution'
  const subject = project ? text('项目名称 / 编号', 'Project / Code') : dimension === 'channels' ? text('渠道名称', 'Channel')
    : dimension === 'tasks' ? text('任务内容', 'Task') : text('工作内容', 'Work item')
  const customer = text('关联客户', 'Customer')
  const member = opportunities ? text('负责销售', 'Owner') : text('计划成员', 'Member')
  const date = opportunities ? text('新建日期', 'Created') : text('最近跟进', 'Last follow-up')
  const money = opportunities ? text('商机金额', 'Opportunity amount') : text('计划金额', 'Planned amount')
  const status = text('执行状态', 'Status')
  const types = {
    opportunities: text('商机工作', 'Opportunities'), projects: text('项目推进', 'Projects'),
    channels: text('渠道跟进', 'Channels'), tasks: text('其他工作', 'Other tasks'),
  }
  return <div className={table.wide}>
    <Table className={`${classes.table} ${classes.details}`} stickyHeader layout="fixed" withRowBorders={false}
      horizontalSpacing="sm" verticalSpacing="sm" aria-label={title}>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col">{subject}</Table.Th>
        {project && <Table.Th scope="col" w="22%">{customer}</Table.Th>}
        <Table.Th scope="col" w="18%">{member}</Table.Th>
        {dimension !== 'tasks' && <Table.Th scope="col" w={126}>{date}</Table.Th>}
        {project && <Table.Th scope="col" w={165} ta="right">{money}</Table.Th>}
        {!opportunities && <Table.Th scope="col" w={112}>{status}</Table.Th>}
      </Table.Tr></Table.Thead>
      <Table.Tbody>{items.map((item, index) => <Table.Tr key={`${item.userId}/${item.type}/${item.id ?? index}`}>
        <Table.Td className={table.full}>
          <Text size="sm" fw={500}>{item.name}</Text>
          {(execution || item.code) && <Text size="xs" c="dimmed">{[execution && types[item.type], item.code].filter(Boolean).join(' · ')}</Text>}
        </Table.Td>
        {project && <Table.Td data-label={customer}>{item.customerName || '—'}</Table.Td>}
        <Table.Td data-label={member}>{item.userName}</Table.Td>
        {dimension !== 'tasks' && <Table.Td data-label={date}>{item.date ?? '—'}</Table.Td>}
        {project && <Table.Td data-label={money} ta="right">{item.amount === null ? '—' : formatMoney(item.amount)}</Table.Td>}
        {!opportunities && <Table.Td data-label={status}>
          <Badge variant="light" color={item.completed ? 'teal' : 'gray'}>
            {item.deleted ? text('已删除', 'Deleted') : item.completed ? text('已完成', 'Done') : text('未完成', 'Open')}
          </Badge>
        </Table.Td>}
      </Table.Tr>)}</Table.Tbody>
    </Table>
  </div>
}

function Records({ data, title }: { data: DetailResponse; title: string }) {
  const text = useMarketText()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(1)
  const term = search.trim().toLowerCase()
  const items = data.items.filter((item) => (filter === 'all' || item.completed === (filter === 'done')) &&
    (!term || [item.name, item.code, item.customerName, item.userName].some((value) => value?.toLowerCase().includes(term))))
  const current = Math.min(page, Math.max(1, Math.ceil(items.length / pageSize)))
  const opportunities = data.dimension === 'opportunities'
  const project = data.dimension === 'projects' || opportunities
  const completed = items.filter((item) => item.completed)
  const sum = (rows: BoardDetail[]) => rows.reduce((total, row) => total + Math.round((row.amount ?? 0) * 100), 0) / 100
  function changeSearch(next: string) { setPage(1); setSearch(next) }
  if (!data.items.length) return <Empty appearance="panel" title={text('本期暂无关联记录', 'No records for this period')} />
  return <Stack gap="sm">
    <Group justify="space-between" gap="sm">
      <SearchInput appearance="form" w={330} value={search} onChange={(event) => changeSearch(event.currentTarget.value)}
        placeholder={project ? text('搜索项目、编号、客户或成员', 'Search project, code, customer or member') : text('搜索名称或成员', 'Search item or member')}
        data-mantine-stop-propagation={search ? 'true' : undefined}
        onKeyDown={(event) => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) changeSearch('') }} />
      {!opportunities && <SegmentedControl aria-label={text('执行状态', 'Status')} value={filter}
        onChange={(value) => { setPage(1); setFilter(value) }} data={[
          { value: 'all', label: text('全部', 'All') }, { value: 'done', label: text('已完成', 'Done') }, { value: 'open', label: text('未完成', 'Open') },
        ]} />}
      {items.length > 0 && <Text size="sm" fw={600}>
        {opportunities ? text(`商机 ${items.length} 个 · 金额合计 ${formatMoney(sum(items))}`, `${items.length} opportunities · ${formatMoney(sum(items))}`)
          : text(`已完成 ${completed.length} / ${items.length} 项`, `Completed ${completed.length} / ${items.length}`)}
        {data.dimension === 'projects' && ` · ${formatMoney(sum(completed))} / ${formatMoney(sum(items))}`}
      </Text>}
    </Group>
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

export function BoardDetails({ period, target, dimension, userId, canUseChannels, name, close, onDenied }: {
  period: Period; target: DetailScope; dimension: DetailKind; userId: string; canUseChannels: boolean
  name: string; close: () => void; onDenied: () => void
}) {
  const text = useMarketText()
  const title = {
    opportunities: text('商机明细', 'Opportunity details'), projects: text('项目推进明细', 'Project progress'),
    channels: text('渠道跟进明细', 'Channel follow-ups'), tasks: text('其他工作明细', 'Other work'), execution: text('任务执行明细', 'Task execution'),
  }[dimension]
  const url = detailQuery(period, target, dimension)
  const { data, error, mutate, isValidating } = useBoardRead<DetailResponse>(url, userId, canUseChannels, onDenied)
  const phase = readPhase({ hasData: !!data, empty: data?.items.length === 0, error, validating: isValidating })
  return <DraggableModal opened title={title} size="min(75rem, 90vw)" returnFocus={false} onClose={close}
    zIndex={getDefaultZIndex('modal') + 1} overlayProps={target.scope === 'team' && target.memberId ? { backgroundOpacity: 0.25 } : undefined}>
    <Stack gap="sm">
      <Text size="sm" c="dimmed" style={{ overflowWrap: 'anywhere' }}>{name} · {period.start} – {period.end}</Text>
      {error && <ReadError error={error} retry={() => void mutate()} loading={isValidating} />}
      {phase === 'pending' && <MarketPending />}
      {data && <Records data={data} title={title} />}
    </Stack>
  </DraggableModal>
}
