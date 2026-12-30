import { Alert, Badge, Button, Group, Stack, Text, Title } from '@mantine/core'
import {
  mdiAccountNetworkOutline, mdiAccountTieOutline, mdiCalendarClockOutline, mdiCardAccountDetailsOutline, mdiCashMultiple,
  mdiFileChartOutline, mdiFileDocumentOutline, mdiHistory, mdiNoteTextOutline, mdiOfficeBuildingOutline, mdiPencilOutline, mdiPlus, mdiPound,
  mdiCashPlus, mdiFlagOutline, mdiPercentOutline, mdiTagOutline, mdiTransitConnectionVariant,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { DetailBackLink } from '@Shared/ui/DetailBackLink'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { IconTabs } from '@App/layout/IconTabs'
import { closingStage } from '../model/workflow'
import { estimatedMargin } from '../model/quoteMath'
import { customerReturn } from '@Features/customers/public/customerLinks'
import { planReturn } from '@Features/marketing/public/planLinks'
import { FormActions } from '@Shared/ui/FormActions'
import { RecordList, RecordListItem } from '@Shared/ui/RecordList'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import BidDesk from '../components/BidDesk'
import type { BidListPosition } from '../components/BidList'
import ProjectAnalysis from '../components/ProjectAnalysis'
import ProjectEntry from '../components/ProjectEntry'
import { ProjectName } from '../components/ProjectName'
import { AddFollowUp, FollowUpList } from '../components/ProjectFollowUps'
import ProjectJourney from '../components/ProjectJourney'
import { formatOpportunityAmount, projectContactsLabel, useProjectLabels, useProjectResults } from '../model/projectLabels'
import { useProjectMutation } from '../hooks/useProjectMutation'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { formatDateTime } from '@Shared/utils/businessDate'
import { formatMoney } from '@Shared/utils/currency'
import { isForbiddenError, isNotFoundError, isResourceUnavailable } from '@Shared/api/httpError'
import { loadProjectsData, projectsBaseUrl, writeProjects, type ProjectDetail, type ProjectMetadata } from '../api/projectApi'
import css from '../components/Journey.module.css'

type Props = { meta: ProjectMetadata; project: ProjectDetail; onChange: (next: ProjectDetail) => void }

function CloseProject({ meta, project, onChange, dismiss }: Props & { dismiss: () => void }) {
  const text = useBilingualText()
  const results = useProjectResults()
  const { fields } = project.content.stages[closingStage]
  const { run, busy, feedback, conflict } = useProjectMutation(project, onChange)
  useWorkspaceGuard(conflict, busy)
  return <DraggableModal opened onClose={dismiss} title={text('确认完结', 'Confirm closure')} busy={busy} size="md">
    <Stack gap="md">
      <Text fw={600}>{project.name}</Text>
      <Group gap="sm">
        <Badge color={fields.项目结果 === 'won' ? 'teal' : 'gray'}>{results[fields.项目结果]}</Badge>
        <Text size="sm">{fields.完结日期}</Text>
        {fields.项目结果 === 'won' && <Text size="sm">{formatMoney(Number(fields.实际签约金额))}</Text>}
      </Group>
      <Alert color="orange">{text('确认后项目及相关单据将永久只读，无法撤销。', 'Closing permanently locks this project and its documents. This cannot be undone.')}</Alert>
      {feedback}
      <FormActions cancelLabel={text('取消', 'Cancel')} submitLabel={text('确认完结', 'Confirm closure')} onCancel={dismiss}
        saving={busy} cancelDisabled={busy} submitDisabled={conflict || !project.canComplete}
        onSubmitClick={() => void run(async () => {
          onChange(await writeProjects<ProjectDetail>(`/${project.id}/complete`, { version: project.version }, meta.requestToken))
        })} />
    </Stack>
  </DraggableModal>
}

function ProjectFacts({ project, canReadChannels }: { project: ProjectDetail; canReadChannels: boolean }) {
  const text = useBilingualText()
  const separator = text('、', ', ')
  const channels = canReadChannels && project.channels?.map(({ fullName }) => fullName).join(separator)
  const { statusLabel, types } = useProjectLabels()
  const margin = Number.isFinite(project.estimatedGrossProfit) ? estimatedMargin(project.opportunityAmount, project.estimatedGrossProfit) : ''
  function fact(icon: string, label: string, value: string, className?: string) {
    return <div className={className}>
      <dt><Icon path={icon} size={0.72} aria-hidden />{label}</dt>
      <dd>{value}</dd>
    </div>
  }
  return <div className={css.facts} role="group" aria-label={text('项目基本信息', 'Project information')}>
    <dl className={css.data}>
      {fact(mdiPound, text('项目编号', 'Project code'), project.code, css.code)}
      {fact(mdiOfficeBuildingOutline, text('客户', 'Customer'), project.customerName)}
      {fact(mdiCardAccountDetailsOutline, text('联系人', 'Contacts'), projectContactsLabel(project, text))}
      {fact(mdiAccountTieOutline, text('负责销售', 'Sales owner'), project.ownerName)}
      {fact(mdiFlagOutline, text('项目状态', 'Project status'), statusLabel(project))}
      {fact(mdiTagOutline, text('项目类型', 'Project type'), types[project.projectType])}
      {fact(mdiCashMultiple, text('商机金额（元）', 'Opportunity amount (CNY)'), formatOpportunityAmount(project.opportunityAmount), css.amount)}
      {fact(mdiCashPlus, text('预估毛利（元）', 'Estimated gross profit (CNY)'), formatOpportunityAmount(project.estimatedGrossProfit), css.amount)}
      {fact(mdiPercentOutline, text('预估毛利率', 'Estimated gross margin'), margin ? `${margin}%` : '—')}
      {fact(mdiCalendarClockOutline, text('预签时间', 'Expected signing date'), project.expectedSigningDate)}
      {channels && fact(mdiAccountNetworkOutline, text('关联渠道', 'Linked channels'), channels, css.channels)}
    </dl>
  </div>
}

function EventLog({ project }: { project: ProjectDetail }) {
  const text = useBilingualText()
  const events = project.content.events.slice().reverse()
  if (!events.length) return <Empty appearance="panel" title={text('暂无操作记录', 'No activity yet')} />
  return <div className={css.events}>
    <div className={css.columns} aria-hidden="true">
      <span>{text('操作时间', 'Time')}</span><span>{text('操作人', 'User')}</span><span>{text('操作内容', 'Activity')}</span>
    </div>
    <RecordList aria-label={text('操作记录', 'Activity log')}>
      {events.map((item, index) => <RecordListItem key={events.length - index}>
        <Text c="dimmed" size="sm">{formatDateTime(item.time)}</Text>
        <Text fw={600} size="sm">{item.userName}</Text>
        <Text size="sm" className={css.prose}>{item.description}</Text>
      </RecordListItem>)}
    </RecordList>
  </div>
}

export default function ProjectFile({ id, meta }: { id: string; meta: ProjectMetadata }) {
  const text = useBilingualText()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const approvals = params.get('from') === 'approvals'
  const reviewQuery = new URLSearchParams()
  if (params.get('handled') === 'true') reviewQuery.set('handled', 'true')
  const reviewPage = Number(params.get('page'))
  if (Number.isInteger(reviewPage) && reviewPage > 1 && reviewPage <= 100000) reviewQuery.set('page', String(reviewPage))
  const origin = location.state ?? {}
  const plan = planReturn(origin.marketPlan)
  const state = approvals && !plan ? { listKey: origin.listKey } : origin
  const grouped = state.projectView !== 'list'
  const back = plan ?? (approvals ? `/projects/approvals${reviewQuery.size ? `?${reviewQuery}` : ''}`
    : grouped ? '/projects' : '/projects?view=list')
  const requested = params.get('view')
  const [project, setProject] = useState<ProjectDetail>()
  const [error, setError] = useState<unknown>()
  const [refreshing, setRefreshing] = useState(true)
  const [refreshId, setRefreshId] = useState(0)
  const [locked, setLocked] = useState(false)
  const [editor, setEditor] = useState<'identity' | 'follow-up' | 'close' | null>(null)
  useEffect(() => {
    if (!refreshing) return
    let active = true
    loadProjectsData<ProjectDetail>(`${projectsBaseUrl}/${encodeURIComponent(id)}`).then((record) => {
      if (!active) return
      if (record.id !== id) throw new Error('Mismatched project')
      setProject(record)
      setError(null)
    }).catch((reason) => {
      if (!active) return
      setError(reason)
      if (isResourceUnavailable(reason)) setProject(undefined)
    }).finally(() => { if (active) setRefreshing(false) })
    return () => { active = false }
  }, [id, refreshing])

  const refresh = () => {
    if (locked || editor) return
    setRefreshing(true)
    setRefreshId(value => value + 1)
  }
  const quoteId = params.get('quoteId')
  const [quoteListPosition, setQuoteListPosition] = useState<BidListPosition | null>(null)
  function changeView(next: string, selected: string | null = null) {
    const query = new URLSearchParams()
    if (next !== 'stage') query.set('view', next)
    if (selected !== null) query.set('quoteId', selected)
    if (approvals) {
      query.set('from', 'approvals')
      reviewQuery.forEach((value, key) => query.set(key, value))
    }
    if (next !== 'quote') setQuoteListPosition(null)
    setParams(query, { replace: selected === null, state })
  }
  const backLabel = plan ? text('返回计划', 'Back to plan') : approvals ? text('返回报价审批', 'Back to approvals')
    : grouped ? text('返回项目看板', 'Back to project board') : text('返回项目列表', 'Back to projects')
  const customer = customerReturn(state?.customerOrigin, 'projects')
  const returned = customer
    ? <DetailBackLink {...customer} label={text('返回客户详情', 'Back to customer details')} />
    : <DetailBackLink to={back} state={state} label={backLabel} />
  const feedback = isNotFoundError(error) ? <Empty appearance="panel" title={text('项目不存在', 'Project not found')} /> :
    error ? <ReadError error={error} loading={refreshing} retry={refresh} /> : null
  if (!project) return <Stack>{returned}{feedback || <WorkspacePending />}</Stack>
  const editable = project.result === 'open' && (meta.isAdmin || project.ownerId === meta.userId)
  if (editor === 'follow-up' && !editable) setEditor(null)
  const tabs = [
    { tabKey: 'stage', label: text('项目进展', 'Progress'), icon: mdiTransitConnectionVariant },
    { tabKey: 'analysis', label: text('项目分析(C631S)', 'Analysis (C631S)'), icon: mdiFileChartOutline },
    { tabKey: 'follow-ups', label: text('跟进记录', 'Follow-ups'), icon: mdiNoteTextOutline },
    { tabKey: 'quote', label: text('报价单', 'Quotation'), icon: mdiFileDocumentOutline },
    { tabKey: 'history', label: text('操作记录', 'Activity'), icon: mdiHistory },
  ]
  const active = Math.max(0, tabs.findIndex((item) => item.tabKey === requested))
  const view = tabs[active].tabKey
  const props = { project, meta, onChange: setProject, onLock: setLocked }
  function finish(next: ProjectDetail) { setEditor(null); setProject(next) }
  function followUpUnavailable(reason: unknown) {
    setEditor(null)
    setProject(undefined)
    setError(reason)
    // Losing write access need not prevent a fresh read-only view.
    if (isForbiddenError(reason)) setRefreshing(true)
  }
  const refreshAction = <RefreshButton label={text('刷新项目', 'Refresh project')} loading={refreshing} disabled={locked || Boolean(editor)} onClick={refresh} />
  const bid = view === 'quote' && <BidDesk key={quoteId ?? 'list'} {...props} quoteId={quoteId}
    listPosition={quoteListPosition} rememberList={setQuoteListPosition}
    backLink={approvals ? returned : <DetailBackLink label={text('返回报价单列表', 'Back to quotes')} to="?view=quote" state={state} />}
    refresh={refreshAction}
    onSelect={(selected) => changeView('quote', selected)}
    onHandled={() => approvals ? void navigate(back, { replace: true, state }) : changeView('history')} />
  if (bid && quoteId !== null) return <Stack gap="md">
    {feedback}
    <div inert={refreshing || undefined} aria-busy={refreshing}>{bid}</div>
  </Stack>
  const projectActions = <>
    {!editable && <Badge color="gray">{text('只读', 'Read only')}</Badge>}
    {refreshAction}
    {editable && <Button variant="default" h="var(--app-toolbar-field-size)" leftSection={<Icon path={mdiPencilOutline} size={0.85} aria-hidden="true" />}
      disabled={locked || refreshing} onClick={() => setEditor('identity')}>{text('编辑项目资料', 'Edit project')}</Button>}
  </>
  return <Stack gap="md" className={css.file}>
    <IconTabs aria-label={text('项目详情', 'Project details')} tabs={tabs} active={active}
      aside={<div className={css.heading}>{returned}<Title order={1}><ProjectName project={project} /></Title></div>}
      onTabChange={(_, key) => { if (view !== key) changeView(key) }}>
      {view !== 'analysis' && <WorkspaceToolbar className={css.summary} actions={projectActions}>
        <ProjectFacts project={project} canReadChannels={meta.canReadChannels} />
      </WorkspaceToolbar>}
      {feedback}
      {view === 'stage' && project.content.events.some(event => event.type === 'manualHistory') && (
        <Alert color="orange" role="note">
          {text('手动处理｜AI 助手：历史阶段的补勾依据项目进度推定，不代表当时已逐项核实。处理依据见操作记录。',
            'Manual entry by AI assistant. Historical checkmarks were inferred from progress, not verified at the time. See activity for details.')}
        </Alert>
      )}
      <div inert={refreshing || undefined} aria-busy={refreshing}>
        {view === 'quote' ? bid :
          view === 'follow-ups' ? <FollowUpList records={project.content.followUps} canReadChannels={meta.canReadChannels && project.channels !== null}
            addAction={editable &&
              <Button h="var(--app-toolbar-field-size)" leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />} aria-haspopup="dialog"
                disabled={refreshing} onClick={() => setEditor('follow-up')}>{text('新增跟进', 'Add follow-up')}</Button>} /> :
          view === 'analysis' ? <ProjectAnalysis key={project.id} project={project} meta={meta} actions={projectActions} editable={editable}
            refreshId={refreshId} onLock={setLocked} onSaved={event => setProject(current => current && ({ ...current,
              content: { ...current.content, events: [...current.content.events, event] } }))} /> :
          view === 'history' ? <EventLog project={project} /> :
            <ProjectJourney {...props} key={project.version} onQuote={(selected) => changeView('quote', selected)}
              onCloseProject={() => setEditor('close')} />}
      </div>
    </IconTabs>
    {editor === 'identity' && <ProjectEntry mode="edit" project={project} meta={meta} onClose={() => setEditor(null)} onChange={finish} />}
    {editor === 'follow-up' && editable && <AddFollowUp project={project} meta={meta} onClose={() => setEditor(null)} onChange={finish}
      onHideChannels={() => setProject({ ...project, channels: null })} onUnavailable={followUpUnavailable} />}
    {editor === 'close' && <CloseProject project={project} meta={meta} dismiss={() => setEditor(null)} onChange={finish} />}
  </Stack>
}
