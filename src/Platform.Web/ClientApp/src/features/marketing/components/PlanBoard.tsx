import { Alert, Button, SegmentedControl, Stack, Text, Title } from '@mantine/core'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { isForbiddenError, isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { AppSelect } from '@Shared/ui/AppSelect'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { boardQuery, detailQuery } from '../api/marketingPlansApi'
import { useBoardRead } from '../hooks/useBoardRead'
import { boardWeek, type BoardOverview, type DetailKind, type DetailScope } from '../model/board'
import type { Completion, WorkSelection } from '../model/completion'
import { isPlanKind, periodFor, type Period, type PlanKind } from '../model/plans'
import { planTabParams, validDate } from '../public/planLinks'
import { BoardCompletion, CompletionDetails } from './BoardCompletion'
import { BoardDetails, BoardRecords } from './BoardDetails'
import { BoardResults } from './BoardResults'
import { BoardTeam } from './BoardTeam'
import { FollowUpWorkbench } from './FollowUpWorkbench'
import { PeriodTools } from './PeriodTools'
import classes from '../Board.module.css'

type DrillDown = { period: Period; dimension: DetailKind; trigger: HTMLButtonElement; target: DetailScope }
type Viewer = { userId: string; canUseChannels: boolean; scope: DetailScope['scope'] }

function BoardContent({ scope, data, today, kind, onDenied, workUrl, reload }: {
  scope: DetailScope['scope']; data: BoardOverview; today: string; kind: PlanKind; onDenied: () => void
  workUrl: string | null; reload: number
}) {
  const text = useBilingualText()
  const { personal, groups, groupId, periods, canUseChannels } = data
  const group = scope === 'team' ? groups.find((item) => item.id === groupId) : undefined
  const [selection, setSelection] = useState<{ id: string; trigger: HTMLButtonElement; returnTo?: string }>()
  const [detail, setDetail] = useState<DrillDown>()
  const [selectedWork, setSelectedWork] = useState<{ filter: WorkSelection; trigger: HTMLButtonElement; memberId?: string }>()
  const overlay = !!detail || !!selectedWork
  const member = group && selection && data.members.find((item) => item.userId === selection.id && item.userId !== personal.userId)
  const memberScope = group && member && { scope: 'team' as const, groupId: group.id, memberId: member.userId }
  const period = periods[kind]
  const common = { period, today }
  const reader = { userId: personal.userId, canUseChannels, onDenied }
  const completion = useBoardRead<Completion>(workUrl, personal.userId, canUseChannels, { freshOnMount: true, reload })
  const items = completion.error ? undefined : completion.data?.items
  const memberItems = member && items?.filter((item) => item.userId === member.userId)
  const selectedItems = selectedWork?.memberId ? memberItems : items
  function statistics(nested = false) {
    const rows = nested ? memberItems : items
    if (completion.error) return <ReadError error={completion.error} retry={() => void completion.mutate()} loading={completion.isValidating} />
    if (!rows) return <WorkspacePending />
    return <BoardCompletion items={rows} period={period} member={nested}
      open={(filter, trigger) => setSelectedWork({ filter, trigger, memberId: nested ? member?.userId : undefined })} />
  }

  // Never turn a removed member's drill-down into a query for the whole group.
  if (selection && !member) setSelection(undefined)
  if (selectedWork && !selectedItems) setSelectedWork(undefined)
  if (detail?.target.scope === 'team' && (!group || (detail.target.memberId && !member))) setDetail(undefined)

  function closeMember() {
    setSelection(undefined)
    queueMicrotask(() => selection?.trigger.focus({ preventScroll: true }))
  }
  function closeDetail() {
    setDetail(undefined)
    queueMicrotask(() => detail?.trigger.focus({ preventScroll: true }))
  }
  const work = text('本周工作明细', 'Weekly work details')
  if (isResourceUnavailable(completion.error)) return <Alert color="orange">
    {text('查看权限已变化。', 'Access has changed.')}
    <Button variant="subtle" onClick={onDenied}>{text('重新载入看板', 'Reload board')}</Button>
  </Alert>
  return <>
    {scope === 'personal' ? <BoardResults {...common} person={personal} personal completion={statistics()}
      open={(period, dimension, trigger) => setDetail({ period, dimension, trigger, target: { scope } })} />
      : group ? <BoardTeam data={data} period={period} today={today} completion={statistics()} work={items}
        openTotal={(period, dimension, trigger) => setDetail({ period, dimension, trigger, target: { scope, groupId: group.id } })}
        openMember={(id, trigger) => setSelection({ id, trigger })} />
      : <Empty appearance="compact" title={text('暂无可查看的用户组', 'No groups available')} />}
    {group && member && memberScope && selection && <DraggableModal opened title={text(`${member.name} · 个人看板`, `${member.name} · Personal board`)}
      size="min(76rem, 90vw)" onClose={closeMember} returnFocus={false} trapFocus={!overlay}
      closeOnClickOutside={!overlay} closeOnEscape={!overlay} attributes={{ content: { inert: overlay || undefined } }}>
      <Stack gap="md" miw={0}>
        <Text size="sm" c="dimmed">{group.name} · {period.start} – {period.end} · {text('只读', 'Read only')}
        </Text>
        <BoardResults {...common} person={member} returnTo={selection.returnTo} completion={statistics(true)}
          open={(period, dimension, trigger, source) => {
            setSelection((current) => current && { ...current, returnTo: source })
            setDetail({ period, dimension, trigger, target: memberScope })
          }} />
        {kind === 'week' && member.week.metrics && <>
          <Title order={3} fz="lg" fw={600}>{work}</Title>
          <BoardRecords {...reader} title={work} period={period} target={memberScope} dimension="execution" />
        </>}
      </Stack>
    </DraggableModal>}
    {selectedWork && selectedItems && <CompletionDetails period={period}
      items={selectedItems} initial={selectedWork.filter} nested={!!selectedWork.memberId}
      name={member?.name ?? group?.name ?? personal.name} close={() => {
        setSelectedWork(undefined)
        queueMicrotask(() => selectedWork.trigger.focus({ preventScroll: true }))
      }} />}
    {detail && <BoardDetails {...reader} period={detail.period} dimension={detail.dimension} target={detail.target}
      name={detail.target.scope === 'personal' ? personal.name : member?.name ?? group?.name ?? ''} close={closeDetail} />}
  </>
}

function BoardPage({ userId, canUseChannels, scope, url, today, period, select, groupId, changeGroup, onDenied }: Viewer & {
  url: string; today: string; period: Period; select: (kind: PlanKind, date?: string) => void
  groupId?: string; changeGroup: (group?: string) => void; onDenied: () => void
}) {
  const text = useBilingualText()
  const [following, setFollowing] = useState(false)
  const { data, error, mutate, isValidating } = useBoardRead<BoardOverview>(url, userId, canUseChannels, { freshOnMount: true })
  const personal = scope === 'personal'
  const target: DetailScope | null = personal ? { scope: 'personal' } : data?.groupId ? { scope, groupId: data.groupId } : null
  const filled = personal ? data?.personal[period.kind].metrics : data?.members.some((person) => person[period.kind].metrics)
  const workUrl = target && filled ? detailQuery(period, target, 'completion') : null
  const [reload, setReload] = useState(0)
  const refresh = () => {
    void mutate()
    setReload((value) => value + 1)
  }
  return <Stack gap="md" miw={0}>
    <WorkspaceToolbar actions={personal &&
      <Button h="var(--app-toolbar-field-size)" aria-haspopup="dialog" onClick={() => setFollowing(true)}
        leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}>{text('新增跟进', 'Add follow-up')}</Button>
    }>
      <SegmentedControl<PlanKind> aria-label={text('统计周期', 'Reporting period')} h="var(--app-toolbar-field-size)"
        className={classes.period} withItemsBorders={false}
        value={period.kind} onChange={(kind) => select(kind)} data={[
          { value: 'week', label: text('周度', 'Week') }, { value: 'month', label: text('月度', 'Month') },
          { value: 'quarter', label: text('季度', 'Quarter') }, { value: 'year', label: text('年度', 'Year') },
        ]} />
      <PeriodTools kind={period.kind} date={period.start} today={today} toolbar change={(date) => select(period.kind, date)} />
      {!personal && data && data.groups.length > 1 && <AppSelect appearance="toolbar" w={200} aria-label={text('查看用户组', 'Select group')}
        data={data.groups.map(({ id, name }) => ({ value: id, label: name }))} value={data.groupId}
        allowDeselect={false} onChange={(id) => { if (id) changeGroup(id) }} />}
      {!personal && data?.groups.length === 1 && <Text size="sm">{data.groups[0].name}</Text>}
      <RefreshButton label={personal ? text('刷新个人看板', 'Refresh personal board') : text('刷新团队看板', 'Refresh team board')}
        onClick={refresh} loading={isValidating} />
    </WorkspaceToolbar>
    {error && (groupId && isForbiddenError(error) ? <Alert color="orange">
      {text('当前组的查看权限已变化。', 'Access to this group has changed.')}
      <Button variant="subtle" onClick={() => changeGroup()}>{text('重新载入看板', 'Reload board')}</Button>
    </Alert> : <ReadError error={error} retry={refresh} loading={isValidating} />)}
    {!error && !data && <WorkspacePending />}
    {personal && following && <FollowUpWorkbench userId={userId} period={period} channelsAllowed={canUseChannels && data?.canUseChannels !== false}
      onClose={() => setFollowing(false)} onSaved={refresh} />}
    {data && <BoardContent key={`${period.kind}/${data.groupId}/${data.canUseChannels}/${workUrl}`} scope={scope} data={data} today={today}
      kind={period.kind} onDenied={onDenied} workUrl={workUrl} reload={reload} />}
  </Stack>
}

export function PlanBoard(viewer: Viewer) {
  const [params, setParams] = useSearchParams()
  const [groupId, changeGroup] = useState<string>()
  const [revision, setRevision] = useState(0)
  const today = getBusinessToday()
  const anchor = params.get('date')
  const selected = params.get('kind')
  const kind = isPlanKind(selected) ? selected : 'week'
  const week = boardWeek(kind, validDate(anchor) ? anchor : today)
  const url = boardQuery(week, groupId)
  // Recheck access before rendering cached data, even when switching back to a previously visited week or group.
  return <BoardPage {...viewer} key={`${url}/${revision}`} url={url} today={today} period={periodFor(kind, week.start)}
    groupId={groupId} changeGroup={changeGroup} onDenied={() => setRevision((value) => value + 1)}
    select={(next, date = week.start) => setParams(planTabParams(viewer.scope, boardWeek(next, date).start, next), { replace: true })} />
}
