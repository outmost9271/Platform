import { Badge, Stack, Text, UnstyledButton } from '@mantine/core'
import { mdiBriefcaseOutline, mdiTextSearch } from '@mdi/js'
import { useState, type MouseEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import useSWR from 'swr'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RecordList } from '@Shared/ui/RecordList'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { SearchInput } from '@Shared/ui/SearchInput'
import { useListReturn } from '@App/navigation/useListReturn'
import { usePagedSearch } from '@Shared/hooks/usePagedSearch'
import { readPhase } from '@Shared/utils/readPhase'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { PortfolioToolbar, type PortfolioView } from '../components/PortfolioToolbar'
import { ProjectBoard } from '../components/ProjectBoard'
import { GroupedBoard } from '../components/GroupedBoard'
import { useProjectLanes, type GroupedPosition } from '../hooks/useProjectLanes'
import { defaultBoardOptions, type ProjectBoardData } from '../model/projectBoard'
import { getStageName, useProjectLabels, useProjectResults, useStageText } from '../model/projectLabels'
import ProjectEntry from '../components/ProjectEntry'
import { emptyFilters, projectQuery, selectStage, type ProjectFilters } from '../model/projectFilters'
import { formatDateTime } from '@Shared/utils/businessDate'
import { isResourceUnavailable } from '@Shared/api/httpError'
import {
  loadProjectsData, projectsBaseUrl, projectsPageSize, type ProjectListResponse, type ProjectMetadata, type ProjectSummary,
} from '../api/projectApi'
import css from './Portfolio.module.css'

interface PortfolioPosition { search: string; filters: ProjectFilters; grouped?: GroupedPosition }
const defaults: PortfolioPosition = { search: '', filters: emptyFilters }

function usePortfolio(view: PortfolioView) {
  const board = view !== 'list'
  const { initial, detailLink, remember, page, setPage, onPageLoaded } = useListReturn(defaults, projectsPageSize)
  const [filters, setFilters] = useState(initial.filters)
  const search = usePagedSearch(initial.search, setPage)
  const grouped = view === 'grouped'
  const groups = useProjectLanes({ enabled: grouped && !search.pending, filters, search: search.query }, initial.grouped)
  const position = { filters, search: search.query }
  // Read column offsets at navigation time, not on every render or scroll event.
  const snapshot = () => grouped ? { ...position, grouped: groups.position() } : position
  const link = detailLink(position)
  const query = projectQuery(board ? null : page, search.query, filters)
  const key = `${projectsBaseUrl}${board ? '/board' : ''}${query ? `?${query}` : ''}`
  const request = useSWR<ProjectListResponse | ProjectBoardData>(search.pending ? null : key, loadProjectsData, {
    keepPreviousData: false, shouldRetryOnError: false, dedupingInterval: 0,
    onSuccess: response => onPageLoaded('items' in response ? response : { total: response.summary.count }),
  })
  const error = groups.unavailable ?? request.error
  const validating = request.isValidating || groups.loading
  const response = !search.pending && !isResourceUnavailable(error) ? request.data : undefined
  const data = response && 'items' in response ? response : undefined
  const overview = response && 'summary' in response ? response : undefined
  const total = overview?.summary.count ?? data?.total
  const phase = readPhase({ hasData: Boolean(response), empty: total === 0, error, validating })
  const text = useBilingualText()
  const refresh = () => { void request.mutate(); groups.refresh() }
  const apply = (next: ProjectFilters) => { search.apply(); setFilters(next); groups.reset() }
  const reset = () => { setFilters(emptyFilters); setPage(1); search.setInput(''); groups.reset() }
  const changeSearch = (next: string) => {
    if (next.trim() !== search.query) groups.reset()
    search.setInput(next)
  }
  const filtered = Boolean(search.input) || query !== (board ? '' : `page=${page}`)
  const searchBox = <SearchInput w="clamp(225px,20vw,320px)" miw={0} value={search.input} maxLength={200} loading={search.pending || request.isLoading}
    placeholder={text('搜索项目、客户或编号', 'Search name, customer or code')}
    onChange={(event) => changeSearch(event.currentTarget.value)}
    onKeyDown={(event) => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Enter') search.apply()
      if (event.key === 'Escape') changeSearch('')
    }} />
  const refreshButton = <RefreshButton label={text('刷新', 'Refresh')} loading={validating} disabled={search.pending} onClick={refresh} />
  const feedback = <>
    {error && <ReadError error={error} retry={refresh} loading={validating} />}
    {phase === 'pending' && <WorkspacePending />}
    {total === 0 && <Empty appearance="panel" className={css.empty} iconSize={2.2}
      mdiPath={filtered ? mdiTextSearch : mdiBriefcaseOutline}
      title={filtered ? text('没有符合条件的记录', 'No matching records') : text('还没有项目', 'No projects yet')}
      description={filtered ? text('请调整或清空筛选条件。', 'Adjust or clear the filters.') : text('新建项目，开始记录客户需求。', 'Create a project to start discovery.')} />}
  </>
  const footer = data && data.total > 0 && <ListFooter total={data.total} page={page} pageSize={projectsPageSize}
    onPageChange={(value) => { setPage(value); window.scrollTo(0, 0) }}>
    {text(`共 ${data.total} 条`, `${data.total} records`)}
  </ListFooter>
  return {
    data, overview, total, filters, feedback, footer, apply, reset, filtered, searchBox, refreshButton,
    groups, query, link: grouped ? {
      state: { ...link.state, projectView: view },
      onClick: (event: MouseEvent) => detailLink(snapshot()).onClick(event),
    } : link,
    remember: () => ({ ...remember(snapshot()), projectView: view }),
  }
}

function StagePosition({ stage, stagePath }: Pick<ProjectSummary, 'stage' | 'stagePath'>) {
  const current = stagePath.indexOf(stage)
  if (current < 0) return null
  return <div className={css.position}>
    <span className={css.meter} aria-hidden="true">
      {stagePath.map((id, index) => <i key={id} data-past={index < current} data-current={index === current} />)}
    </span>
    <span>{current + 1} / {stagePath.length}</span>
  </div>
}

export function Portfolio({ meta, direct = false }: { meta: ProjectMetadata; direct?: boolean }) {
  const text = useBilingualText()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const [params, setParams] = useSearchParams()
  const close = () => direct ? void navigate('/projects', { replace: true }) : setAdding(false)
  const requested = !direct && params.get('view')
  const view = requested === 'board' || requested === 'grouped' ? requested : 'list'
  const [options, setOptions] = useState(defaultBoardOptions)
  const list = usePortfolio(view)
  const switchView = (next: PortfolioView) => setParams(next === 'list' ? {} : { view: next }, { replace: true })
  const results = useProjectResults()
  const stageText = useStageText()
  const { statuses, types } = useProjectLabels()
  const statusLabel = text('项目状态', 'Project status')
  const typeLabel = text('项目类型', 'Project type')
  const signingLabel = text('预签时间', 'Expected signing date')
  const steps = [text('项目总数', 'All stages'), ...meta.stages.map((stage) => stageText(stage.name)), text('已完结', 'Closed')]
  const counts = list.data?.stageCounts
  const total = counts?.reduce((sum, count) => sum + count, 0)
  return <Stack gap="md" className={css.workspace}>
    <PortfolioToolbar meta={meta} steps={steps} results={results} filters={list.filters} apply={list.apply} filtered={list.filtered} total={list.total}
      view={view} switchView={switchView} reset={list.reset} create={() => setAdding(true)}
      search={list.searchBox} refresh={list.refreshButton} />
    {view === 'list' && <div className={css.pipeline} role="group" aria-label={text('按项目阶段筛选', 'Filter by stage')}>
      {steps.map((label, index) => <UnstyledButton key={index} className={css.phase}
        aria-pressed={index ? list.filters.stage.includes(String(index)) : !list.filters.stage.length}
        onClick={() => list.apply(selectStage(list.filters, index))}>
        <span className={css.phaseLabel}>{label}</span>
        <strong>{(index ? counts?.[index - 1] : total) ?? '—'}</strong>
      </UnstyledButton>)}
    </div>}
    {list.feedback}
    {list.overview && list.overview.summary.count > 0 && (view === 'grouped'
      ? <GroupedBoard key={list.query} data={list.overview} groups={list.groups} filters={list.filters} apply={list.apply} steps={steps} link={list.link} />
      : <ProjectBoard data={list.overview} steps={steps} results={results}
        options={options} setOptions={setOptions} filters={list.filters} showList={next => { list.apply(next); switchView('list') }} />)}
    {Boolean(list.data?.items.length) && <div>
      <div className={`${css.line} ${css.columns}`} aria-hidden="true">
        <span>{text('项目 / 编号', 'Project / Code')}</span><span>{text('客户 / 联系人', 'Customer / Contacts')}</span>
        <span>{text('当前阶段', 'Stage')}</span><span>{statusLabel}</span><span>{typeLabel}</span>
        <span>{text('负责销售', 'Sales owner')}</span><span>{signingLabel}</span><span>{text('最近更新', 'Updated')}</span>
      </div>
      <RecordList variant="clickable" aria-label={text('项目列表', 'Projects')}>
        {list.data?.items.map((item) => <li key={item.id}>
          <Link className={`${css.line} ${css.record}`} to={`/projects/${encodeURIComponent(item.id)}`} {...list.link}>
            <div>
              <Text data-record-title size="sm" fw={600} lineClamp={2} title={item.name}>{item.name}</Text>
              <Text size="xs" c="dimmed"><span className={css.code}>{item.code}</span>
                {item.analysisCount > 0 && text(` · 分析存档 ${item.analysisCount} 次`, ` · ${item.analysisCount} archived`)}
              </Text>
            </div>
            <div>
              <Text size="sm" lineClamp={2} title={item.customerName}>{item.customerName}</Text>
              <Text size="xs" c="dimmed">{item.contacts.map(({ name }) => name).join(text('、', ', '))}</Text>
            </div>
            <div>{item.result !== 'open' ? <Badge variant="light" color={item.result === 'won' ? 'teal' : 'gray'}>{results[item.result]}</Badge>
              : <><Text size="sm" fw={500}>{stageText(getStageName(meta.stages, item.stage, ''))}</Text>
                <StagePosition stage={item.stage} stagePath={item.stagePath} /></>}</div>
            <div data-label={statusLabel}>{item.projectStatus === 'highRisk'
              ? <Badge variant="light" color="red">{statuses[item.projectStatus]}</Badge>
              : statuses[item.projectStatus]}</div>
            <Text size="sm" data-label={typeLabel}>{types[item.projectType]}</Text>
            <Text size="sm" data-label={text('负责销售', 'Sales owner')}>{item.ownerName}</Text>
            <Text size="sm" data-label={signingLabel}>{item.expectedSigningDate}</Text>
            <Text c="dimmed" size="sm" data-label={text('最近更新', 'Updated')}>{formatDateTime(item.updatedAt)}</Text>
          </Link>
        </li>)}
      </RecordList>
    </div>}
    {list.footer}
    {(adding || direct) && <ProjectEntry meta={meta} mode="create" onClose={close}
      onCreated={id => void navigate(`/projects/${encodeURIComponent(id)}`, { replace: direct, state: direct ? undefined : list.remember() })} />}
  </Stack>
}
