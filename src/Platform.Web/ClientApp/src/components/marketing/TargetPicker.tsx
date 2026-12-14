import { Checkbox, getDefaultZIndex, Group, ScrollArea, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import useSWR from 'swr'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { MarketPending, ReadError, useMarketText } from '@Components/projects/market'
import { formatMoney, isProjectUnavailable, type PagedResponse } from '@Components/projects/projectApi'
import { FormActions } from '@Components/ui/FormActions'
import { ListFooter } from '@Components/ui/ListFooter'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { SearchInput } from '@Components/ui/SearchInput'
import { usePagedSearch } from '@Hooks/usePagedSearch'
import { loadModule } from '@Utils/ModuleApi'
import { readPhase } from '@Utils/readPhase'
import { plansUrl, sumAmounts, type Option, type Target, type TargetType } from './plans'

const pageSize = 30

export function TargetPicker({ type, userId, value, originalProjects, onCancel, onConfirm }: {
  type: TargetType
  userId: string
  value: Target[]
  originalProjects: Target[]
  onCancel: () => void
  onConfirm: (targets: Target[]) => void
}) {
  const text = useMarketText()
  const project = type === 'project'
  const title = project ? text('选择项目', 'Select projects') : text('选择渠道', 'Select channels')
  const [selection, setSelection] = useState(value)
  const [page, setPage] = useState(1)
  const search = usePagedSearch('', setPage)
  const url = `${plansUrl}/options?` + new URLSearchParams({ type, search: search.query, offset: String((page - 1) * pageSize) })
  const request = useSWR<PagedResponse<Option>>(search.pending ? null : [url, userId],
    () => loadModule(url), { keepPreviousData: false, dedupingInterval: 0, shouldRetryOnError: false })
  const denied = isProjectUnavailable(request.error)
  const data = search.pending || denied ? undefined : request.data
  const lastPage = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 0
  if (lastPage && page > lastPage) setPage(lastPage)
  const phase = readPhase({ hasData: page <= lastPage, empty: data?.total === 0,
    error: request.error, validating: request.isValidating })
  const limitReached = selection.length >= 100
  const total = selection.length
  return <DraggableModal opened title={title} size="lg" returnFocus={false} zIndex={getDefaultZIndex('modal') + 1} onClose={onCancel}>
    <Stack gap="sm">
      <SearchInput appearance="form" data-autofocus value={search.input} maxLength={200}
        placeholder={project ? text('搜索项目名称或编号', 'Search project name or code') : text('搜索渠道全称', 'Search channel name')}
        loading={search.pending || request.isValidating} onChange={(event) => search.setInput(event.currentTarget.value)}
        data-mantine-stop-propagation={search.input ? 'true' : undefined}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') search.apply()
          if (event.key === 'Escape') search.setInput('')
        }} />
      {request.error && <ReadError error={request.error} retry={() => void request.mutate()} loading={request.isValidating} />}
      {phase === 'pending' && <MarketPending />}
      {data?.total === 0 && <Empty appearance="compact" title={search.query ? text('没有符合条件的记录', 'No matching records')
        : project ? text('暂无可推进的项目', 'No open projects') : text('暂无渠道', 'No channels yet')} />}
      {data && data.total > 0 && page <= lastPage && <>
        <ScrollArea.Autosize key={url} mah="min(40dvh, 360px)" offsetScrollbars scrollbarSize={5}>
          <RecordList aria-label={title}>
            {data.items.map((item) => {
              const selected = selection.find((target) => target.id === item.id)
              const original = project ? originalProjects.find((target) => target.id === item.id) ?? item : item
              return <RecordListItem key={item.id}>
                <Checkbox w="100%" aria-label={item.name} checked={Boolean(selected)} disabled={!selected && limitReached}
                  styles={{ labelWrapper: { flex: 1, minWidth: 0 }, label: { overflowWrap: 'anywhere', cursor: 'pointer' } }}
                  label={<Group component="span" justify="space-between" wrap="nowrap" align="flex-start">
                    <Text span size="sm">{item.name}</Text>
                    {project && <Text span size="sm" flex="none">{formatMoney(original.amount ?? 0)}</Text>}
                  </Group>} description={item.code || undefined}
                  onChange={() => setSelection(selected ? selection.filter((target) => target.id !== item.id) : [...selection, original])} />
              </RecordListItem>
            })}
          </RecordList>
        </ScrollArea.Autosize>
        <ListFooter appearance="compact" total={data.total} page={page} pageSize={pageSize} onPageChange={setPage}>
          {text(`共 ${data.total} 项`, `${data.total} results`)}
        </ListFooter>
      </>}
      <Text size="sm" role="status" fw={500}>
        {text(`已选 ${total} 项`, `${total} selected`)}{project && ` · ${formatMoney(sumAmounts(selection))}`}
        {limitReached && text('（已达上限）', ' (limit reached)')}
      </Text>
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={onCancel} submitDisabled={denied}
        submitLabel={text('确定', 'Confirm')} onSubmitClick={() => onConfirm(selection)} />
    </Stack>
  </DraggableModal>
}
