import { Alert, Badge, Button, Group, SegmentedControl, Stack, Text } from '@mantine/core'
import { useRef, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { usePagedSearch } from '@Shared/hooks/usePagedSearch'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { AppSelect } from '@Shared/ui/AppSelect'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { SearchInput } from '@Shared/ui/SearchInput'
import { readPhase } from '@Shared/utils/readPhase'
import { fxiaokeProjectsPath, fxiaokeProjectsUrl, type FxiaokePage } from '../api/fxiaokeProjects'
import type { Choice } from '../api/projectApi'
import { FxiaokeRecords } from '../components/FxiaokeRecords'
import { projectChoices } from '../model/workflow'

const lastPage = ({ total, pageSize }: FxiaokePage) => Math.max(1, Math.ceil(total / pageSize))

export default function FxiaokeProjects({ userId }: { userId: string }) {
  const text = useBilingualText()
  const [page, setPage] = useState(1)
  const search = usePagedSearch('', setPage)
  const searchBox = useRef<HTMLInputElement>(null)
  const [owner, setOwner] = useState<Choice>()
  const [stage, setStage] = useState<string | null>(null)
  const [issuesOnly, setIssuesOnly] = useState(false)
  const [denied, setDenied] = useState(false)
  const { mutate: clearCache } = useSWRConfig()
  const url = fxiaokeProjectsUrl(page, search.query, owner?.id, stage, issuesOnly)
  const { data: response, error, isValidating, isLoading, mutate } = useSWR(
    search.pending || denied ? null : [url, userId],
    ([path]) => loadModule<FxiaokePage>(path),
    {
      keepPreviousData: false, refreshInterval: 0, dedupingInterval: 0, shouldRetryOnError: false,
      onSuccess: (result) => {
        if (page > lastPage(result)) setPage(lastPage(result))
      },
      onError: (failure) => {
        if (!isResourceUnavailable(failure)) return
        setDenied(true)
        // A later retry or a different filter must not resurrect a rejected snapshot.
        void clearCache((key) => Array.isArray(key) && key[1] === userId &&
          typeof key[0] === 'string' && key[0].startsWith(`${fxiaokeProjectsPath}?`), undefined, { revalidate: false })
      },
    }
  )
  if (denied || isResourceUnavailable(error)) {
    return <Alert color="orange">{text('当前账号无法查看纷享项目。', 'This account cannot access Fxiaoke projects.')}</Alert>
  }
  const data = !search.pending && response && page <= lastPage(response) ? response : undefined
  const phase = readPhase({ hasData: !!data, empty: data?.total === 0, error, validating: isValidating })
  const owners = projectChoices(data?.owners, owner ? [owner] : [], text('不可用', 'Unavailable'))
  const stages = new Set(data?.stages)
  if (stage) stages.add(stage)
  const filtered = Boolean(search.input.trim() || owner || stage || issuesOnly)
  const refresh = () => void mutate()
  const reset = () => {
    search.setInput('')
    setOwner(undefined)
    setStage(null)
    setIssuesOnly(false)
    setPage(1)
    searchBox.current?.focus()
  }

  return <Stack gap="md">
    <WorkspaceToolbar role="search" aria-label={text('筛选纷享项目', 'Filter Fxiaoke projects')}>
      <SearchInput ref={searchBox} flex="1 1 16rem" maw={320} miw={0} maxLength={200}
        placeholder={text('搜索纷享项目', 'Search Fxiaoke projects')} value={search.input} loading={search.pending || isLoading}
        onChange={(event) => search.setInput(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') search.apply()
          if (event.key === 'Escape') search.setInput('')
        }} />
      <AppSelect appearance="toolbar" w="12rem" maw="100%" searchable clearable filterActive={!!owner}
        aria-label={text('负责人', 'Owner')} placeholder={text('全部负责人', 'All owners')}
        data={owners.data} value={owner?.id ?? null} nothingFoundMessage={data && text('未找到匹配项', 'No matches')}
        onChange={(value) => { setOwner(value ? owners.select([value])[0] : undefined); search.apply() }} />
      <AppSelect appearance="toolbar" w="12rem" maw="100%" clearable filterActive={!!stage}
        aria-label={text('原阶段', 'Source stage')} placeholder={text('全部阶段', 'All stages')}
        data={[...stages]} value={stage} nothingFoundMessage={data && text('未找到匹配项', 'No matches')}
        onChange={(value) => { setStage(value); search.apply() }} />
      <SegmentedControl h="var(--app-toolbar-field-size)" aria-label={text('核对范围', 'Review scope')}
        value={issuesOnly ? 'issues' : 'all'} onChange={(value) => { setIssuesOnly(value === 'issues'); search.apply() }}
        data={[{ value: 'all', label: text('全部', 'All') }, { value: 'issues', label: text('待核对', 'Needs review') }]} />
      <RefreshButton label={text('刷新纷享项目', 'Refresh Fxiaoke projects')} loading={isValidating} disabled={search.pending} onClick={refresh} />
      {filtered && <Button variant="light" h="var(--app-toolbar-field-size)" onClick={reset}>{text('清空筛选', 'Clear filters')}</Button>}
    </WorkspaceToolbar>
    <Group gap="xs">
      <Badge color="gray" tt="none">{text('只读', 'Read only')}</Badge>
      <Text size="sm" c="dimmed">{text('历史和在途项目均保留纷享原阶段，不能发起本地审批，也不会自动计入业绩。',
        'All projects retain their original stages. They cannot enter local approvals or automatically count toward sales.')}</Text>
      {data && !data.configured && <Badge color="orange" tt="none">{text('未配置纷享同步', 'Fxiaoke sync not configured')}</Badge>}
    </Group>
    {error && <ReadError error={error} retry={refresh} loading={isValidating} />}
    {phase === 'pending' && <WorkspacePending />}
    {data && (data.total === 0 ? <Empty appearance="panel"
      title={filtered ? text('没有符合条件的记录', 'No matching records') : text('暂无纷享项目', 'No Fxiaoke projects yet')}
      description={filtered ? text('请调整或清空筛选条件。', 'Adjust or clear the filters.') : undefined} />
      : <FxiaokeRecords key={url} items={data.items} />)}
    {(phase === 'pending' || !!data?.total) && <ListFooter pending={!data} total={data?.total ?? 0} page={page} pageSize={data?.pageSize}
      onPageChange={(value) => { setPage(value); window.scrollTo(0, 0) }}>
      {data && text(`共 ${data.total} 个纷享项目`, `${data.total} Fxiaoke projects`)}
    </ListFooter>}
  </Stack>
}
