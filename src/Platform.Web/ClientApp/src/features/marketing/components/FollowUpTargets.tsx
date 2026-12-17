import { Badge, Group, Stack, Text } from '@mantine/core'
import { useEffect, useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { usePagedSearch } from '@Shared/hooks/usePagedSearch'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RecordButton, RecordList } from '@Shared/ui/RecordList'
import { SearchInput } from '@Shared/ui/SearchInput'
import { useBoardRead } from '../hooks/useBoardRead'
import { followUpPageSize, targetsUrl, type FollowUpKind, type FollowUpTarget, type FollowUpTargets } from '../model/followUps'
import type { Period } from '../model/plans'
import classes from './FollowUpWorkbench.module.css'

export function FollowUpTargetsPane({ kind, week, userId, canUseChannels, selectedId, select, onReady }: {
  kind: FollowUpKind; week: Period; userId: string; canUseChannels: boolean; selectedId?: string
  select: (item: FollowUpTarget, token: string) => void; onReady?: (data: FollowUpTargets) => void
}) {
  const text = useBilingualText()
  const [page, setPage] = useState(1)
  const search = usePagedSearch('', setPage)
  const selected = useRef<HTMLButtonElement>(null)
  const url = search.pending ? null : targetsUrl(kind, week, search.query, page)
  const { data, error, isValidating, mutate } = useBoardRead<FollowUpTargets>(url, userId, canUseChannels)
  const lastPage = data && Math.max(1, Math.ceil(data.total / followUpPageSize))
  if (lastPage && page > lastPage) setPage(lastPage)
  const customer = kind === 'customer'
  const placeholder = {
    project: text('搜索项目名称、编号或客户', 'Search project, code or customer'),
    customer: text('搜索客户全称或简称', 'Search customer name or alias'),
    channel: text('搜索渠道名称或主要合作厂商', 'Search channel or vendor'),
  }[kind]
  const remaining = { project: text('其他项目', 'Other projects'), customer: text('其他客户', 'Other customers'), channel: text('其他渠道', 'Other channels') }
  const planned = customer ? text('本周项目关联客户', 'Customers of planned projects') : text('本周计划', 'Weekly plan')

  useEffect(() => {
    if (data && !search.input && page === 1) onReady?.(data)
  }, [data, onReady, search.input, page])
  useEffect(() => {
    if (selectedId) selected.current?.scrollIntoView({ block: 'nearest' })
  }, [selectedId])

  function section(items: FollowUpTarget[], priority: boolean) {
    if (!items.length || !data) return null
    const label = priority ? planned : remaining[kind]
    const done = items.filter((item) => item.completed).length
    return <Stack gap={4} miw={0}>
      <Group justify="space-between" gap="xs" px="xs">
        <Text size="sm" fw={600}>{label}</Text>
        <Text size="xs" c="dimmed">{priority && !customer
          ? text(`${done} / ${items.length} 已跟进`, `${done} / ${items.length} followed up`) : priority ? items.length : data.total}</Text>
      </Group>
      <RecordList variant="clickable" aria-label={label}>
        {items.map((item) => {
          const active = item.id === selectedId
          const subtitle = customer ? item.lastDate ? text(`最近跟进：${item.lastDate}`, `Last follow-up: ${item.lastDate}`)
            : text('暂无跟进记录', 'No follow-ups') : [item.code, item.customerName].filter(Boolean).join(' · ')
          return <li key={item.id}>
            <RecordButton aria-haspopup={false} aria-pressed={active} ref={active ? selected : undefined}
              className={classes.option} disabled={!data.requestToken} onClick={() => select(item, data.requestToken)}>
              <span>
                <span data-record-title>{item.name}</span>
                {subtitle && <Text span display="block" mt={3} size="xs" c="dimmed">{subtitle}</Text>}
              </span>
              {priority && !customer && <Badge component="span" variant="light" color={item.completed ? 'teal' : 'gray'}>
                {item.completed ? text('已跟进', 'Done') : text('未跟进', 'Open')}
              </Badge>}
            </RecordButton>
          </li>
        })}
      </RecordList>
    </Stack>
  }

  return <div className={classes.targets}>
    <SearchInput appearance="form" data-autofocus placeholder={placeholder} maxLength={200} value={search.input}
      loading={search.pending || isValidating} onChange={(event) => search.setInput(event.currentTarget.value)}
      data-mantine-stop-propagation={search.input ? 'true' : undefined} onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') search.apply()
        if (event.key === 'Escape') search.setInput('')
      }} />
    <Stack className={classes.scroll} key={url} gap="md">
      {error && <ReadError error={error} retry={() => void mutate()} loading={isValidating} />}
      {!error && !data && <WorkspacePending />}
      {data && !data.planned.length && !data.items.length && <Empty appearance="compact"
        title={search.query ? text('没有匹配的对象', 'No matching records') : text('暂无可跟进的对象', 'No records available')} />}
      {data && section(data.planned, true)}
      {data && section(data.items, false)}
      {data && data.total > followUpPageSize && <ListFooter appearance="compact" total={data.total} page={data.page}
        pageSize={followUpPageSize} onPageChange={setPage}>{text(`共 ${data.total} 条`, `${data.total} records`)}</ListFooter>}
    </Stack>
  </div>
}
