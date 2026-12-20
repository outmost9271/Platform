import { Loader, Stack } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useState } from 'react'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError } from '@Shared/layout/ReadFeedback'
import { AppSelect } from '@Shared/ui/AppSelect'
import { useBoardRead } from '../hooks/useBoardRead'
import { moreTargets, targetChoices, targetsUrl, type FollowUpTarget, type TargetPage, type TargetScope } from '../model/followUps'

const option = ({ id, name, code }: FollowUpTarget) => ({ value: id, label: code ? `${name} · ${code}` : name })

/** Keep paging inside the dropdown. Never add a selected label to unrelated search results. */
export function FollowUpTargetSelect({ scope, userId, initial, selected, select, onPickerChange }: {
  scope: TargetScope; userId: string; initial?: TargetPage; selected?: FollowUpTarget
  select: (item: FollowUpTarget, token: string) => void; onPickerChange: (opened: boolean) => void
}) {
  const text = useBilingualText()
  const customer = 'week' in scope
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState<string | null>(null)
  const [previous, setPrevious] = useState<TargetPage[]>([])
  const term = search?.trim() ?? ''
  const [query] = useDebouncedValue(term, 250)
  const waiting = term !== query
  const firstPage = !query && !previous.length ? initial : undefined
  const url = open && !waiting && !firstPage ? targetsUrl(scope, query, previous.length + 1) : null
  const request = useBoardRead<TargetPage>(url, userId, false)
  const page = firstPage ?? request.data
  const loading = open && (waiting || (!page && !request.error))
  const items = !open || waiting || isResourceUnavailable(request.error) ? [] : targetChoices(page ? [...previous, page] : previous)
  const choices = items.map(option)
  const echo = selected && option(selected)
  const token = page?.requestToken ?? previous[0]?.requestToken
  function changeSearch(value: string | null) {
    setSearch(value)
    setPrevious([])
  }

  return <Stack gap={4} miw={0}>
    <AppSelect required searchable allowDeselect={false} data-autofocus={customer || undefined} openOnFocus={false}
      label={customer ? text('客户', 'Customer') : text('关联项目', 'Project')}
      placeholder={customer ? text('搜索客户全称或简称', 'Search customer name or alias') : text('搜索项目名称或编号', 'Search project name or code')}
      maxLength={200} autoComplete="off" value={selected?.id ?? null} searchValue={search ?? echo?.label ?? ''}
      data={echo && !items.some(({ id }) => id === echo.value) ? [echo, ...choices] : choices}
      filter={() => choices} onSearchInput={changeSearch} onChange={(id) => {
        const item = items.find((candidate) => candidate.id === id)
        if (item && (!customer || token)) select(item, token ?? '')
      }}
      onDropdownOpen={() => { setOpen(true); onPickerChange(true) }}
      onDropdownClose={() => { setOpen(false); changeSearch(null); onPickerChange(false) }}
      onFocus={(event) => event.currentTarget.select()} maxDropdownHeight={240}
      scrollAreaProps={{ onBottomReached: () => {
        if (page && !waiting && moreTargets(scope, page)) setPrevious([...previous, page])
      } }}
      rightSection={loading ? <Loader size="xs" /> : undefined} aria-busy={loading}
      nothingFoundMessage={loading ? text('正在查询…', 'Searching…') : request.error ? text('加载失败', 'Could not load options')
        : customer ? text('没有匹配的客户', 'No matching customers') : text('没有匹配的项目', 'No matching projects')} />
    {request.error && <ReadError error={request.error} retry={() => void request.mutate()} loading={request.isValidating} />}
  </Stack>
}
