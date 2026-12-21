import { Loader, Stack } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useState } from 'react'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError } from '@Shared/layout/ReadFeedback'
import { AppSelect } from '@Shared/ui/AppSelect'
import { plansUrl } from '../api/marketingPlansApi'
import { useBoardRead } from '../hooks/useBoardRead'
import { moreTargets, targetChoices, targetsUrl, type FollowUpTarget, type TargetOptions, type TargetPage, type TargetScope } from '../model/followUps'
import type { ProjectChoice } from '../model/plans'

const option = ({ id, name, code }: FollowUpTarget) => ({ value: id, label: code ? `${name} · ${code}` : name })

type Selection<T extends FollowUpTarget> = {
  userId: string; selected?: T; error?: string; select: (item: T, token: string) => void; onPickerChange: (opened: boolean) => void
}

export function FollowUpTargetSelect({ scope, ...props }: Selection<FollowUpTarget> & { scope: TargetScope; initial?: TargetPage }) {
  const text = useBilingualText()
  const customer = 'period' in scope
  return <PagedTargetSelect<FollowUpTarget, TargetPage> {...props} mode={customer ? 'customer' : 'project'}
    label={customer ? text('客户', 'Customer') : text('关联项目', 'Project')}
    urlFor={(query, page) => targetsUrl(scope, query, page)} more={(page) => moreTargets(scope, page)} />
}

export function PlanProjectSelect(props: Selection<ProjectChoice>) {
  const text = useBilingualText()
  return <PagedTargetSelect<ProjectChoice, TargetOptions<ProjectChoice>> {...props} mode="planProject"
    label={text('项目', 'Project')} more={(page, number) => number * 30 < page.total}
    urlFor={(search, page) => `${plansUrl}/options?` + new URLSearchParams({ type: 'project', search, offset: String((page - 1) * 30) })} />
}

/** Keep paging inside the dropdown. Never add a selected label to unrelated search results. */
function PagedTargetSelect<T extends FollowUpTarget, Page extends TargetOptions<T>>({ mode, label, urlFor, more,
  userId, initial, selected, select, onPickerChange, error }: Selection<T> & {
  mode: 'customer' | 'project' | 'planProject'; label: string; initial?: Page
  urlFor: (query: string, page: number) => string; more: (page: Page, number: number) => boolean
}) {
  const text = useBilingualText()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState<string | null>(null)
  const [previous, setPrevious] = useState<Page[]>([])
  const term = search?.trim() ?? ''
  const [query] = useDebouncedValue(term, 250)
  const waiting = term !== query
  const firstPage = !query && !previous.length ? initial : undefined
  const number = previous.length + 1
  const url = open && !waiting && !firstPage ? urlFor(query, number) : null
  const request = useBoardRead<Page>(url, userId, false)
  const customer = mode === 'customer'
  // A re-added project must not pick up a stale stage while the options are being revalidated.
  const page = mode === 'planProject' && (request.isValidating || request.error) ? undefined : firstPage ?? request.data
  const loading = open && (waiting || (!page && !request.error))
  const items = !open || waiting || isResourceUnavailable(request.error) ? [] : targetChoices<T>(page ? [...previous, page] : previous)
  const choices = items.map(option)
  const echo = selected && option(selected)
  const token = page?.requestToken ?? previous[0]?.requestToken
  function changeSearch(value: string | null) {
    setSearch(value)
    setPrevious([])
  }

  return <Stack gap={4} miw={0}>
    <AppSelect required searchable allowDeselect={false} data-autofocus={mode !== 'project' || undefined} openOnFocus={false}
      label={label} error={error}
      placeholder={customer ? text('搜索客户全称或简称', 'Search customer name or alias')
        : mode === 'planProject' ? text('搜索未完结项目名称或编号', 'Search open projects by name or code')
        : text('搜索项目名称或编号', 'Search project name or code')}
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
        if (page && !waiting && more(page, number)) setPrevious([...previous, page])
      } }}
      rightSection={loading ? <Loader size="xs" /> : undefined} aria-busy={loading}
      nothingFoundMessage={loading ? text('正在查询…', 'Searching…') : request.error ? text('加载失败', 'Could not load options')
        : customer ? text('没有匹配的客户', 'No matching customers') : text('没有匹配的项目', 'No matching projects')} />
    {request.error && <ReadError error={request.error} retry={() => void request.mutate()} loading={request.isValidating} />}
  </Stack>
}
