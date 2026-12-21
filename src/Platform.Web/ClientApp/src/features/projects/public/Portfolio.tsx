import { Badge, Button, Group, SegmentedControl, Stack, Text, Title, UnstyledButton } from '@mantine/core'
import { mdiBriefcaseOutline, mdiChevronRight, mdiFilterOffOutline, mdiPlus, mdiTextSearch } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import useSWR from 'swr'
import { Empty } from '@Shared/ui/Empty'
import { AppSelect } from '@Shared/ui/AppSelect'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RecordList } from '@Shared/ui/RecordList'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { SearchInput } from '@Shared/ui/SearchInput'
import { useListReturn } from '@App/navigation/useListReturn'
import { usePagedSearch } from '@Shared/hooks/usePagedSearch'
import { readPhase } from '@Shared/utils/readPhase'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { getStageName, useProjectLabels, useStageText } from '../model/projectLabels'
import ProjectEntry from '../components/ProjectEntry'
import { projectQuery } from '../model/workflow'
import { formatDateTime } from '@Shared/utils/businessDate'
import { isResourceUnavailable } from '@Shared/api/httpError'
import {
  loadProjectsData, projectsBaseUrl, projectsPageSize, type ProjectListResponse, type ProjectMetadata,
} from '../api/projectApi'
import css from './Portfolio.module.css'

const defaults = { search: '', mine: false, result: '', stage: 0 }

function usePortfolio() {
  const { initial, detailLink, remember, page, setPage, onPageLoaded } = useListReturn(defaults, projectsPageSize)
  const [mine, setMine] = useState(initial.mine)
  const [stage, setStage] = useState(initial.stage)
  const [result, setResult] = useState(initial.result)
  const search = usePagedSearch(initial.search, setPage)
  const filters = { mine, stage, result, search: search.query }
  const key = `${projectsBaseUrl}?${projectQuery(page, search.query, mine, stage, result)}`
  const request = useSWR<ProjectListResponse>(search.pending ? null : key, loadProjectsData, {
    keepPreviousData: false, shouldRetryOnError: false, onSuccess: onPageLoaded, dedupingInterval: 0,
  })
  const data = !search.pending && !isResourceUnavailable(request.error) ? request.data : undefined
  const phase = readPhase({ hasData: Boolean(data), empty: data?.total === 0, error: request.error, validating: request.isValidating })
  const text = useBilingualText()
  const refresh = () => void request.mutate()
  const reset = () => {
    setMine(false); setStage(0); setResult(''); setPage(1); search.setInput('')
  }
  const filtered = Boolean(search.input || mine || result || stage)
  const tools = <Group gap="xs" wrap="nowrap" maw="100%">
    <SearchInput w="clamp(225px,20vw,360px)" miw={0} value={search.input} maxLength={200} loading={search.pending || request.isLoading}
      placeholder={text('搜索项目、客户或编号', 'Search name, customer or code')}
      onChange={(event) => search.setInput(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') search.apply()
        if (event.key === 'Escape') search.setInput('')
      }} />
    <RefreshButton label={text('刷新', 'Refresh')} loading={request.isValidating} disabled={search.pending} onClick={refresh} />
  </Group>
  const feedback = <>
    {request.error && <ReadError error={request.error} retry={refresh} loading={request.isValidating} />}
    {phase === 'pending' && <WorkspacePending />}
    {data?.total === 0 && <Empty appearance="panel" className={css.empty} iconSize={2.2}
      mdiPath={filtered ? mdiTextSearch : mdiBriefcaseOutline}
      title={filtered ? text('没有符合条件的记录', 'No matching records') : text('还没有项目', 'No projects yet')}
      description={filtered ? undefined : text('新建项目，开始记录客户需求。', 'Create a project to start discovery.')}
      action={filtered && <Button variant="subtle" leftSection={<Icon path={mdiFilterOffOutline} size={0.75} />} onClick={reset}>
        {text('清空筛选', 'Clear filters')}</Button>} />}
  </>
  const footer = data && data.total > 0 && <ListFooter total={data.total} page={page} pageSize={projectsPageSize}
    onPageChange={(value) => { setPage(value); window.scrollTo(0, 0) }}>
    {text(`共 ${data.total} 条`, `${data.total} records`)}
  </ListFooter>
  return {
    data, mine, stage, result, feedback, footer, tools,
    link: detailLink(filters),
    remember: () => remember(filters),
    toggleMine: (value: boolean) => { search.apply(); setMine(value) },
    selectStage: (value: number) => { search.apply(); setStage(value); setResult('') },
    selectResult: (value: string) => { search.apply(); setResult(value); setStage(value && value !== 'open' ? 6 : 0) },
  }
}

export function Portfolio({ meta, direct = false }: { meta: ProjectMetadata; direct?: boolean }) {
  const text = useBilingualText()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const close = () => direct ? void navigate('/projects', { replace: true }) : setAdding(false)
  const list = usePortfolio()
  const results = { open: text('进行中', 'Open'), won: text('赢单', 'Won'), lost: text('输单', 'Lost'), invalid: text('无效', 'Invalid') }
  const stageText = useStageText()
  const { statuses, types } = useProjectLabels()
  const statusLabel = text('项目状态', 'Project status')
  const typeLabel = text('项目类型', 'Project type')
  const signingLabel = text('预签时间', 'Expected signing date')
  const steps = [text('项目总数', 'All stages'), ...meta.stages.map((stage) => stageText(stage.name)), text('已完结', 'Closed')]
  const counts = list.data?.stageCounts
  const total = counts?.reduce((sum, count) => sum + count, 0)
  return <Stack gap="md" className={css.workspace}>
    <WorkspaceToolbar actions={
      <Button h="var(--app-toolbar-field-size)" leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />} onClick={() => setAdding(true)}>
        {text('新建项目', 'New project')}
      </Button>
    }>
      <Title order={2} fz="var(--app-section-title-size)">{list.mine ? text('我负责的项目', 'My projects') : text('全部项目', 'All projects')}</Title>
      <SegmentedControl h="var(--app-toolbar-field-size)" aria-label={text('项目范围', 'Project scope')}
        value={list.mine ? 'mine' : 'all'} onChange={(v) => list.toggleMine(v === 'mine')}
        data={[{ value: 'all', label: text('全团队', 'Team') }, { value: 'mine', label: text('我负责的', 'Mine') }]} />
      <AppSelect w={138} aria-label={text('项目结果', 'Outcome')} appearance="toolbar" placeholder={text('全部结果', 'All outcomes')}
        value={list.result || null} clearable onChange={(value) => list.selectResult(value ?? '')}
        data={Object.entries(results).map(([value, label]) => ({ value, label }))} />
      {list.tools}
    </WorkspaceToolbar>
    <div className={css.pipeline} role="group" aria-label={text('按项目阶段筛选', 'Filter by stage')}>
      {steps.map((label, index) => <UnstyledButton key={index} className={css.phase} aria-pressed={list.stage === index}
        onClick={() => list.selectStage(index === list.stage ? 0 : index)}>
        <span className={css.phaseLabel}>{label}</span>
        <strong>{(index ? counts?.[index - 1] : total) ?? '—'}</strong>
        {index > 0 && index < steps.length - 1 && <Icon path={mdiChevronRight} size={0.72} aria-hidden="true" />}
      </UnstyledButton>)}
    </div>
    {list.feedback}
    {Boolean(list.data?.items.length) && <div>
      <div className={`${css.line} ${css.columns}`} aria-hidden="true">
        <span>{text('项目 / 编号', 'Project / Code')}</span><span>{text('客户 / 联系人', 'Customer / Contacts')}</span>
        <span>{text('当前阶段', 'Stage')}</span><span>{statusLabel}</span><span>{typeLabel}</span>
        <span>{text('负责销售', 'Sales owner')}</span><span>{signingLabel}</span><span>{text('最近更新', 'Updated')}</span>
      </div>
      <RecordList variant="clickable" aria-label={text('项目列表', 'Projects')}>
        {list.data?.items.map((item) => <li key={item.id}>
          <Link className={`${css.line} ${css.record}`} to={`/projects/${item.id}`} {...list.link}>
            <div>
              <Text data-record-title size="sm" fw={600} lineClamp={2} title={item.name}>{item.name}</Text>
              <Text size="xs" c="dimmed">{item.code}</Text>
            </div>
            <div>
              <Text size="sm" lineClamp={2} title={item.customerName}>{item.customerName}</Text>
              <Text size="xs" c="dimmed">{item.contacts.map(({ name }) => name).join(text('、', ', '))}</Text>
            </div>
            <div>{item.stage === 6 ? <Badge variant="light" color={item.result === 'won' ? 'teal' : 'gray'}>{results[item.result]}</Badge>
              : <><Text size="sm">{stageText(getStageName(meta.stages, item.stage, ''))}</Text>
                <div className={css.meter} aria-hidden="true">{item.stagePath.map((id) => <i key={id} data-filled={id <= item.stage} />)}</div></>}</div>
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
    {(adding || direct) && <ProjectEntry meta={meta} mode="create" replaceRoute={direct}
      rememberList={direct ? undefined : list.remember} onClose={close} />}
  </Stack>
}
