import { Alert, Button, SegmentedControl, Text } from '@mantine/core'
import { mdiClipboardCheckOutline, mdiEyeOutline } from '@mdi/js'
import { useCallback, useMemo, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { AppSelect } from '@Shared/ui/AppSelect'
import { MonthField } from '@Shared/ui/DateField'
import { Empty } from '@Shared/ui/Empty'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { readPhase } from '@Shared/utils/readPhase'
import { GroupDialog, type GroupAction } from './GroupDialog'
import { MemberSelect } from './MemberSelect'
import { PersonalSheet } from './PersonalSheet'
import {
  hasChanges, permissions, toInput, toRows, type Cycle, type InputRow, type Member, type Stage, type UpdateInputs,
  type View, type Workspace,
} from './model'
import { performanceQuery } from './performanceApi'
import { usePerformance, type PerformanceState } from './usePerformance'
import classes from './Performance.module.css'

function status(cycle: Cycle, stage: Stage, view: View) {
  if (view === 'review') return cycle.resultSubmitted ? '已提交结果 · 只读' : '已提交计划 · 只读'
  if (!cycle.planSubmitted) return '提交计划后可填写结果'
  if (stage === 'plan') return cycle.resultSubmitted ? '计划已锁定' : cycle.planChanged ? '计划待重新提交' : '计划已提交'
  if (cycle.planChanged) return '请先重新提交计划'
  if (!cycle.resultSubmitted) return '结果未提交'
  return cycle.resultChanged ? '结果待重新提交' : '结果已提交'
}

function MonthlyWorkspace({ month, view, data, state }: {
  month: string; view: View; data: Workspace; state: PerformanceState
}) {
  const [, setParams] = useSearchParams()
  const { cycle, groupId, selfId } = data
  const groups = view === 'team' ? data.teamGroups : data.reviewGroups
  const [activeId, setActiveId] = useState(selfId)
  const [section, setSection] = useState<Stage>()
  const [dialog, setDialog] = useState<GroupAction>()
  const [draft, setDraft] = useState<{ member: Member; inputs: InputRow[] }>()
  const member = cycle?.members.find(({ id }) => id === activeId) ?? cycle?.members.find(({ id }) => id === selfId) ?? cycle?.members[0]
  const rights = permissions(view, data, member?.id)
  const showScores = !!cycle?.planSubmitted && (view === 'team' || cycle.resultSubmitted)
  // A published plan already has the full review layout, with empty result cells until publication.
  const stage = cycle?.planSubmitted ? section ?? (cycle.planChanged ? 'plan' : 'result') : 'plan'
  const original = useMemo(() => member?.rows.map(toInput) ?? [], [member])
  const inputs = draft && draft.member === member ? draft.inputs : original
  const dirty = inputs !== original && hasChanges(inputs, original)
  const rows = toRows(inputs)
  const { failure, pending, saving, error, clearFailure } = state
  const update = useCallback<UpdateInputs>((change) => {
    if (!member) return
    clearFailure()
    setDraft((last) => ({ member, inputs: change(last && last.member === member ? last.inputs : original) }))
  }, [member, original, clearFailure])
  const busy = pending || saving
  const locked = !!failure?.needsRefresh
  const { confirmLeave } = useWorkspaceGuard(dirty, busy)
  const today = getBusinessToday().slice(0, 7)
  const refresh = () => confirmLeave(state.refresh)
  const submitted = stage === 'plan' ? cycle?.planSubmitted : cycle?.resultSubmitted
  const submit = rights.submit && (stage === 'result' || !cycle?.resultSubmitted)

  function abandon(next?: () => void) {
    confirmLeave(() => {
      setDraft(undefined)
      clearFailure()
      next?.()
    })
  }

  async function save() {
    if (!member || !dirty || !rows || !(rights.plan || rights.result)) return
    if (await state.execute({ type: 'save', member, rows })) setDraft(undefined)
  }

  return <>
    <div className={classes.workspace} aria-busy={busy} inert={busy || !!dialog || undefined}>
      <WorkspaceToolbar actions={cycle && <>
        <Text size="sm" c="dimmed">{status(cycle, stage, view)}</Text>
        {submit && <Button h="var(--app-toolbar-field-size)" variant={dirty ? 'default' : 'filled'} aria-haspopup="dialog"
          disabled={dirty || locked || (stage === 'result' && cycle.planChanged)} onClick={() => setDialog('submit')}>
          {submitted ? '重新提交' : '提交'}全组{stage === 'plan' ? '计划' : '结果'}
        </Button>}
      </>}>
        <MonthField appearance="toolbar" aria-label="选择绩效月份" w={186} allowDeselect={false} value={`${month}-01`}
          getMonthControlProps={(day) => ({ 'aria-current': day.slice(0, 7) === today ? 'date' as const : undefined })}
          onChange={(day) => {
            if (day && day.slice(0, 7) !== month) setParams(performanceQuery(day.slice(0, 7), view, groupId))
          }} />
        {groups.length > 1 ? <AppSelect appearance="toolbar" w={210} aria-label="选择绩效组" allowDeselect={false}
          data={groups.map(({ id, name }) => ({ value: id, label: name }))} value={groupId}
          onChange={(id) => { if (id && id !== groupId) setParams(performanceQuery(month, view, id)) }} />
          : groups.length === 1 && <Text fw={600} className={classes.groupName}>{groups[0].name}</Text>}
        {cycle && member && <MemberSelect cycle={cycle} activeId={member.id} selfId={selfId} editedRows={rows}
          showScores={showScores} select={(id) => abandon(() => setActiveId(id))} />}
        <RefreshButton label="刷新绩效表" loading={pending} onClick={refresh} />
        {rights.roster && <Button variant="default" h="var(--app-toolbar-field-size)" disabled={locked} aria-haspopup="dialog"
          onClick={() => abandon(() => setDialog('roster'))}>调整参与人</Button>}
      </WorkspaceToolbar>
      {!!error && <ReadError error={error} retry={refresh} loading={pending} />}
      {!dialog && failure && <Alert role="alert" color={locked ? 'orange' : 'red'}>
        {failure.message}{locked && (dirty ? ' 当前输入已保留，请先复制需要保留的内容，再刷新核对。' : ' 请刷新核对最新数据。')}
      </Alert>}
      {!groupId ? <Empty appearance="panel" title="该月暂无可查看的绩效组" />
        : !cycle ? <Empty appearance="panel" title={view === 'review' ? '该月暂无已提交的绩效表' : '该月尚未创建绩效表'}
            description={view === 'team' && !rights.create ? '组长创建后可在这里查看。' : undefined}
            action={rights.create && <Button disabled={locked} aria-haspopup="dialog" onClick={() => setDialog('create')}>创建绩效表</Button>} />
          : !member ? <Empty appearance="panel" title="暂无可查看的成员" />
            : <PersonalSheet key={member.id} member={member} inputs={inputs} rows={rows} stage={stage} cycle={cycle}
                rights={rights} dirty={dirty} locked={locked} saving={saving && !dialog} save={() => void save()}
                discard={() => abandon()} update={update}>
                {(view === 'team' || showScores) && <SegmentedControl aria-label="绩效内容" value={stage}
                  data={[{ value: 'plan', label: '计划' }, { value: 'result', label: '结果', disabled: !showScores }]}
                  onChange={(value) => setSection(value === 'result' ? 'result' : 'plan')} />}
              </PersonalSheet>}
    </div>
    {dialog && <GroupDialog action={dialog} data={data} state={state} month={month} stage={stage}
      close={() => { setDialog(undefined); clearFailure() }} />}
  </>
}

const sections = [
  { tabKey: 'team', label: '绩效考核', icon: mdiClipboardCheckOutline },
  { tabKey: 'review', label: '绩效查阅', icon: mdiEyeOutline },
] as const

export function PerformanceWorkspace({ title }: { title: string }) {
  const [params, setParams] = useSearchParams()
  // Crossing midnight must not swap out an open draft on its next keystroke.
  const [initialMonth] = useState(() => getBusinessToday().slice(0, 7))
  const selected = params.get('month') ?? ''
  const month = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(selected) ? selected : initialMonth
  const view = params.get('view') === 'review' ? 'review' : 'team'
  const query = performanceQuery(month, view, params.get('groupId'))
  const state = usePerformance(month, query)
  const { data, error, pending } = state
  const tabs = sections.filter(({ tabKey }) => state.bothViews || (tabKey === 'team' ? data?.teamGroups.length : data?.reviewGroups.length))
  const active = tabs.findIndex((tab) => tab.tabKey === view)
  usePageTitle(tabs[active]?.label ?? title)
  const navigation = tabs.length > 0 ? {
    tabs, active,
    onTabChange: (index: number) => { if (index !== active) setParams(performanceQuery(month, tabs[index].tabKey)) },
  } : undefined

  function content() {
    const phase = readPhase({ hasData: !!data, empty: !data?.cycle, error, validating: pending })
    if (phase === 'failed') return <>
      <ReadError error={error} retry={state.refresh} loading={pending} />
      {params.has('groupId') && <Button variant="default" w="fit-content" onClick={() => setParams(performanceQuery(month, view))}>
        查看当月默认组
      </Button>}
    </>
    if (!data) return <WorkspacePending />
    // A supervisor may have no team of their own. Select only an authorized view.
    if (tabs.length && active < 0) return <Navigate replace to={`?${performanceQuery(month, tabs[0].tabKey)}`} />
    if (params.get('groupId') && !data.groupId && tabs.length) return <Navigate replace to={`?${performanceQuery(month, view)}`} />
    return <MonthlyWorkspace key={`${query}/${data.groupId}`} month={month} view={view} data={data} state={state} />
  }

  return <WorkspacePage title={title} navigation={navigation}>{content()}</WorkspacePage>
}
