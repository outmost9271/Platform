import { Alert, Button, Stack, Text, Title } from '@mantine/core'
import { mdiArrowRight, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { isForbiddenError } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { AppSelect } from '@Shared/ui/AppSelect'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { boardQuery } from '../api/marketingPlansApi'
import { useBoardRead } from '../hooks/useBoardRead'
import { groupSummary, type BoardOverview, type DetailKind, type DetailScope, type TargetRange } from '../model/board'
import { periodFor, type Period, type PlanKind } from '../model/plans'
import { entryPath, validDate } from '../public/planLinks'
import { BoardDetails, BoardRecords } from './BoardDetails'
import { BoardResults, type RangeSelection } from './BoardResults'
import { BoardTeam } from './BoardTeam'
import { FollowUpWorkbench } from './FollowUpWorkbench'
import { PeriodTools } from './PeriodTools'

type DrillDown = { period: Period; dimension: DetailKind; trigger: HTMLButtonElement; target: DetailScope }
type Viewer = { userId: string; canUseChannels: boolean }
type PeriodDisplay = RangeSelection & { memberKind: PlanKind; changeMemberKind: (kind: PlanKind) => void }

function BoardContent({ data, today, display, onDenied }: {
  data: BoardOverview; today: string; display: PeriodDisplay; onDenied: () => void
}) {
  const text = useBilingualText()
  const { personal, groups, groupId, periods, canUseChannels } = data
  const group = groups.find((item) => item.id === groupId)
  const summary = useMemo(() => groupSummary(data, display.memberKind), [data, display.memberKind])
  const [selection, setSelection] = useState<{ id: string; trigger: HTMLButtonElement; range: TargetRange; returnTo?: string }>()
  const [detail, setDetail] = useState<DrillDown>()
  const member = group && selection && data.members.find((item) => item.userId === selection.id && item.userId !== personal.userId)
  const memberScope = group && member && { scope: 'team' as const, groupId: group.id, memberId: member.userId }
  const common = { periods, today, canUseChannels }
  const reader = { userId: personal.userId, canUseChannels, onDenied }

  // Never turn a removed member's drill-down into a query for the whole group.
  if (selection && !member) setSelection(undefined)
  if (detail && ((detail.target.scope === 'team' && (!group || (detail.target.memberId && !member))) ||
    (detail.dimension === 'channels' && !canUseChannels))) setDetail(undefined)

  function closeMember() {
    setSelection(undefined)
    queueMicrotask(() => selection?.trigger.focus({ preventScroll: true }))
  }
  function closeDetail() {
    setDetail(undefined)
    queueMicrotask(() => detail?.trigger.focus({ preventScroll: true }))
  }
  const work = text('本周工作明细', 'Weekly work details')
  const team = group && summary.size > 0 ? {
    size: summary.size, totals: summary.totals,
    open: (period: Period, dimension: DetailKind, trigger: HTMLButtonElement) => setDetail({
      period, dimension, trigger, target: { scope: 'team', groupId: group.id },
    }),
  } : undefined
  return <Stack gap="lg" miw={0}>
    <BoardResults {...common} person={personal} display={display} personal={{ team }}
      open={(period, dimension, trigger) => setDetail({ period, dimension, trigger, target: { scope: 'personal' } })} />
    {group ? <BoardTeam summary={summary} kind={display.memberKind} changeKind={display.changeMemberKind}
      openMember={(id, trigger) => setSelection({ id, trigger,
        range: display.memberKind === 'year' || display.memberKind === 'quarter' ? 'quarterYear' : 'weekMonth' })} />
      : <Empty appearance="compact" title={text('暂无可查看的用户组', 'No groups available')} />}
    {group && member && memberScope && selection && <DraggableModal opened title={text(`${member.name} · 个人看板`, `${member.name} · Personal board`)}
      size="min(76rem, 90vw)" onClose={closeMember} returnFocus={false} trapFocus={!detail}
      closeOnClickOutside={!detail} closeOnEscape={!detail} attributes={{ content: { inert: !!detail || undefined } }}>
      <Stack gap="md" miw={0}>
        <Text size="sm" c="dimmed">{group.name} · {periods.week.start} – {periods.week.end} · {text('只读', 'Read only')}</Text>
        <BoardResults {...common} person={member} returnTo={selection.returnTo}
          display={{ range: selection.range, changeRange: (range) => setSelection({ ...selection, range, returnTo: undefined }) }}
          open={(period, dimension, trigger, source) => {
            setSelection((current) => current && { ...current, returnTo: source })
            setDetail({ period, dimension, trigger, target: memberScope })
          }} />
        {member.week.metrics && <>
          <Title order={3} fz="var(--app-section-title-size)">{work}</Title>
          <BoardRecords {...reader} title={work} period={periods.week} target={memberScope} dimension="execution" />
        </>}
      </Stack>
    </DraggableModal>}
    {detail && <BoardDetails {...reader} period={detail.period} dimension={detail.dimension} target={detail.target}
      name={detail.target.scope === 'personal' ? personal.name : member?.name ?? group?.name ?? ''} close={closeDetail} />}
  </Stack>
}

function BoardPage({ userId, canUseChannels, url, today, date, changeDate, groupId, changeGroup, display, onDenied }: Viewer & {
  url: string; today: string; date: string; changeDate: (date: string) => void; display: PeriodDisplay
  groupId?: string; changeGroup: (group?: string) => void; onDenied: () => void
}) {
  const text = useBilingualText()
  const [following, setFollowing] = useState(false)
  const { data, error, mutate, isValidating } = useBoardRead<BoardOverview>(url, userId, canUseChannels)
  const refresh = () => void mutate()
  const status = data?.personal.week.status
  const missing = status === 'missing'
  const action = data && <Button component={Link} variant="light" h="var(--app-toolbar-field-size)"
    to={entryPath(data.periods.week, missing)}
    leftSection={missing && <Icon path={mdiPlus} size={0.85} aria-hidden="true" />}
    rightSection={!missing && <Icon path={mdiArrowRight} size={0.85} aria-hidden="true" />}>
    {missing ? text('新建周计划', 'New weekly plan')
      : status === 'pending' ? text('填写周计划', 'Fill weekly plan') : text('查看周计划', 'View weekly plan')}
  </Button>
  return <Stack gap="md" miw={0}>
    <WorkspaceToolbar actions={<>
      {action}
      <Button h="var(--app-toolbar-field-size)" aria-haspopup="dialog" onClick={() => setFollowing(true)}
        leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}>{text('新增跟进', 'Add follow-up')}</Button>
    </>}>
      <PeriodTools kind="week" date={date} today={today} toolbar change={changeDate} />
      {data && data.groups.length > 1 && <AppSelect appearance="toolbar" w={220} aria-label={text('查看用户组', 'Select group')}
        data={data.groups.map(({ id, name }) => ({ value: id, label: name }))} value={data.groupId}
        allowDeselect={false} onChange={(id) => { if (id) changeGroup(id) }} />}
      {data?.groups.length === 1 && <Text size="sm" fw={500}>{data.groups[0].name}</Text>}
      <RefreshButton label={text('刷新计划看板', 'Refresh board')} onClick={refresh} loading={isValidating} />
    </WorkspaceToolbar>
    {error && (groupId && isForbiddenError(error) ? <Alert color="orange">
      {text('当前组的查看权限已变化。', 'Access to this group has changed.')}
      <Button variant="subtle" onClick={() => changeGroup()}>{text('重新载入看板', 'Reload board')}</Button>
    </Alert> : <ReadError error={error} retry={refresh} loading={isValidating} />)}
    {!error && !data && <WorkspacePending />}
    {following && <FollowUpWorkbench userId={userId} week={periodFor('week', date)} channelsAllowed={canUseChannels && data?.canUseChannels !== false}
      onClose={() => setFollowing(false)} onSaved={refresh} />}
    {data && <BoardContent key={`${data.groupId}/${data.canUseChannels}`} data={data} today={today} display={display} onDenied={onDenied} />}
  </Stack>
}

export function PlanBoard(viewer: Viewer) {
  const [params, setParams] = useSearchParams()
  const [groupId, setGroupId] = useState<string>()
  const [revision, setRevision] = useState(0)
  const [range, changeRange] = useState<TargetRange>('weekMonth')
  const [memberKind, changeMemberKind] = useState<PlanKind>('month')
  const today = getBusinessToday()
  const anchor = params.get('date')
  const week = periodFor('week', validDate(anchor) ? anchor : today)
  const url = boardQuery(week, groupId)
  // Recheck access before rendering cached data, even when switching back to a previously visited week or group.
  return <BoardPage {...viewer} key={`${url}/${revision}`} url={url} today={today} date={week.start}
    groupId={groupId} changeGroup={setGroupId} onDenied={() => setRevision((value) => value + 1)}
    display={{ range, changeRange, memberKind, changeMemberKind }}
    changeDate={(date) => setParams({ date: periodFor('week', date).start }, { replace: true })} />
}
