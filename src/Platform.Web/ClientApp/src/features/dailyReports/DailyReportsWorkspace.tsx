import { Alert, Avatar, Badge, Button, Group, Skeleton, Stack, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import {
  mdiAccountOutline,
  mdiCalendarTodayOutline,
  mdiCheck,
  mdiCheckCircleOutline,
  mdiLockOutline,
  mdiPencilCircleOutline,
  mdiPencilOutline,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { type RefObject, useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import useSWR from 'swr'
import { isHttpStatus, isNotFoundError } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useLanguage } from '@Shared/i18n/I18n'
import { ReadError } from '@Shared/layout/ReadFeedback'
import { WorkspaceGuardProvider } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { DateField } from '@Shared/ui/DateField'
import { Empty } from '@Shared/ui/Empty'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { formatDateTime, getBusinessToday } from '@Shared/utils/businessDate'
import { readPhase } from '@Shared/utils/readPhase'
import {
  type DailyReportDay,
  type DailyReportResponse,
  type DailyReportSaveResponse,
  type DailyReportUser,
  dailyReportQueryUrl,
  loadDailyReport,
} from './api/dailyReportsApi'
import { ReportEditor } from './components/ReportEditor'
import { ReportReader } from './components/ReportReader'
import { ReportSidebar } from './components/ReportSidebar'
import { useDailyReportEditor } from './hooks/useDailyReportEditor'
import {
  addBusinessDays,
  buildDayStatusMap,
  buildReportSearchParams,
  displayUserName,
  editDeadlineDate,
  findLatestSubmitted,
  findLatestSubmittedBefore,
  formatDateHeading,
  resolveReportRoute,
  upsertDayEntry,
} from './model/dailyReportModel'
import classes from './DailyReports.module.css'

const DAY_MS = 86_400_000
const BEIJING_OFFSET_MS = 28_800_000

function useBusinessDayTick(onNewDay: () => void) {
  const notify = useEffectEvent(onNewDay)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      const wait = DAY_MS - ((Date.now() + BEIJING_OFFSET_MS) % DAY_MS) + 150
      timer = setTimeout(() => {
        notify()
        schedule()
      }, wait)
    }
    schedule()
    return () => clearTimeout(timer)
  }, [])
}

export function DailyReportsWorkspace({ selfId }: { selfId: string }) {
  return (
    <WorkspaceGuardProvider>
      <DailyReportsContent selfId={selfId} />
    </WorkspaceGuardProvider>
  )
}

interface LiveEditSession {
  key: string
  data: DailyReportResponse
}

function DailyReportsContent({ selfId }: { selfId: string }) {
  const text = useBilingualText()
  const { language } = useLanguage()
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const [today, setToday] = useState(getBusinessToday)
  // An implicit 'today' belongs to the entry that opened it. A clock tick must not
  // move an unsaved draft or a revision into a new business day.
  const [opened, setOpened] = useState({ key: location.key, day: today })
  if (opened.key !== location.key) setOpened({ key: location.key, day: today })
  const route = resolveReportRoute(searchParams, today)
  const selectedDate = !searchParams.has('date') && opened.day < today ? opened.day : route.date
  const selectedUserId = route.userId ?? selfId
  const isSelf = selectedUserId === selfId
  const currentKey = `${selectedUserId}:${selectedDate}`
  const latestKeyRef = useRef(currentKey)
  useLayoutEffect(() => { latestKeyRef.current = currentKey }, [currentKey])

  // Live edit session holds the editing=true snapshot so switching into/out of edit never flashes or double-fetches.
  const [liveEdit, setLiveEdit] = useState<LiveEditSession | null>(null)
  const [enteringEdit, setEnteringEdit] = useState(false)
  const [reloading, setReloading] = useState(false)
  const editing = liveEdit?.key === currentKey
  if (liveEdit && !editing) setLiveEdit(null)

  // Retain stable directory & same-user calendar marks across transitions so navigation feels steady.
  const [knownUsers, setKnownUsers] = useState<DailyReportUser[]>([])
  const [knownDays, setKnownDays] = useState<{ userId: string; days: DailyReportDay[] } | null>(null)

  const queryUrl = useMemo(
    () => dailyReportQueryUrl({ date: selectedDate, userId: route.userId }),
    [selectedDate, route.userId],
  )

  const swrKey = `${queryUrl}#${selfId}`
  const query = useSWR<DailyReportResponse>(swrKey, () => loadDailyReport(queryUrl), {
    keepPreviousData: false,
    shouldRetryOnError: false,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    onSuccess(res) {
      setToday(res.today)
      setKnownUsers(res.users)
      setKnownDays({ userId: res.userId, days: res.days })
    },
  })

  // Keep today fresh across Beijing midnight without discarding unsaved edits.
  useBusinessDayTick(() => setToday(getBusinessToday()))

  const navigateTo = useCallback(
    (nextDate: string, nextUserId: string) => {
      setSearchParams(buildReportSearchParams(nextDate, today, nextUserId, selfId, searchParams))
    },
    [today, selfId, searchParams, setSearchParams],
  )

  const handleDraftSaved = useCallback(
    (res: DailyReportSaveResponse, date: string) => {
      void query.mutate(
        (prev) => {
          if (!prev || prev.date !== date || prev.userId !== selfId) return prev
          const days = upsertDayEntry(prev.days, date, false)
          setKnownDays({ userId: selfId, days })
          return {
            ...prev,
            today: res.today,
            canEdit: res.canEdit,
            report: res.report,
            days,
          }
        },
        { revalidate: false },
      )
    },
    [query, selfId],
  )

  const handleSubmitted = useCallback(
    (res: DailyReportSaveResponse, date: string, wasRevision: boolean) => {
      setLiveEdit(null)
      void query.mutate(
        (prev) => {
          const base = prev ?? (liveEdit?.key === `${selfId}:${date}` ? liveEdit.data : undefined)
          if (!base || base.date !== date || base.userId !== selfId) return prev
          const days = upsertDayEntry(base.days, date, true)
          setKnownDays({ userId: selfId, days })
          return {
            ...base,
            today: res.today,
            canEdit: res.canEdit,
            report: res.report,
            followUps: res.followUps,
            days,
          }
        },
        { revalidate: false },
      )
      notifications.show({
        color: 'teal',
        message: wasRevision
          ? text('日报修改已保存。', 'Changes saved.')
          : text('日报已提交。', 'Daily report submitted.'),
        icon: <Icon path={mdiCheck} size={1} />,
      })
    },
    [query, liveEdit, selfId, text],
  )

  const activeData = editing ? liveEdit.data : query.data
  const phase = editing
    ? 'ready'
    : readPhase({
        hasData: Boolean(activeData),
        empty: false,
        error: query.error,
        validating: query.isValidating,
      })

  const users = activeData?.users ?? knownUsers
  const days = activeData?.days ?? (knownDays?.userId === selectedUserId ? knownDays.days : [])
  const dayStatusMap = useMemo(() => buildDayStatusMap(days), [days])

  const datePresets = useMemo(
    () => [
      { value: today, label: text('今天', 'Today') },
      { value: addBusinessDays(today, -1), label: text('昨天', 'Yesterday') },
    ],
    [today, text],
  )

  const fetchLiveForEdit = useCallback(
    async (keySnapshot: string, dateSnapshot: string, userIdSnapshot?: string) => {
      const liveUrl = dailyReportQueryUrl({ date: dateSnapshot, userId: userIdSnapshot, editing: true })
      const fresh = await loadDailyReport(liveUrl)
      if (latestKeyRef.current !== keySnapshot) return null
      setToday(fresh.today)
      setKnownUsers(fresh.users)
      setKnownDays({ userId: fresh.userId, days: fresh.days })
      return fresh
    },
    [],
  )

  const handleEnterEdit = async () => {
    if (!activeData || !isSelf || !activeData.canEdit || !activeData.report?.submittedAt) return
    const keySnapshot = currentKey
    setEnteringEdit(true)
    try {
      const fresh = await fetchLiveForEdit(keySnapshot, selectedDate, route.userId)
      if (!fresh) return
      if (!fresh.canEdit) {
        setLiveEdit(null)
        await query.mutate(fresh, { revalidate: false })
        notifications.show({
          color: 'orange',
          message: text(
            '该日报已超过可修改期限，已切换为只读。',
            'This report has passed its edit window and is now read-only.',
          ),
        })
        return
      }
      setLiveEdit({ key: keySnapshot, data: fresh })
    } catch {
      notifications.show({
        color: 'red',
        message: text('无法进入编辑，请重试。', 'Unable to enter edit mode. Please try again.'),
      })
    } finally {
      setEnteringEdit(false)
    }
  }

  const handleRefresh = async () => {
    setReloading(true)
    try {
      // mutate() alone may return cached data on failure. Only a successful read
      // for the active document can replace the user's text.
      const fresh = editing
        ? await fetchLiveForEdit(currentKey, selectedDate, route.userId)
        : await loadDailyReport(queryUrl)
      if (!fresh || latestKeyRef.current !== currentKey) return
      if (editing && fresh.canEdit && fresh.report?.submittedAt) {
        setLiveEdit({ key: currentKey, data: fresh })
      } else {
        setLiveEdit(null)
        await query.mutate(fresh, { revalidate: false })
      }
      return fresh
    } catch {
      notifications.show({ color: 'red', message: text('刷新失败，请重试。', 'Failed to refresh. Please try again.') })
    } finally {
      setReloading(false)
    }
  }

  const refreshRef = useRef<() => void>(() => {})

  return (
    <Stack gap="lg" miw={0} className={classes.workspace}>
      <WorkspaceToolbar
        actions={
          <>
            {selectedDate !== today && (
              <Button
                type="button"
                variant="default"
                h="var(--app-toolbar-field-size)"
                leftSection={<Icon path={mdiCalendarTodayOutline} size={0.82} aria-hidden />}
                onClick={() => navigateTo(today, selectedUserId)}
              >
                {text('回到今天', 'Today')}
              </Button>
            )}
            {!isSelf && (
              <Button
                type="button"
                variant="light"
                h="var(--app-toolbar-field-size)"
                leftSection={<Icon path={mdiAccountOutline} size={0.82} aria-hidden />}
                onClick={() => navigateTo(selectedDate, selfId)}
              >
                {text('我的日报', 'My report')}
              </Button>
            )}
            {isSelf && activeData?.report?.submittedAt && activeData.canEdit && !editing && (
              <Button
                type="button"
                h="var(--app-toolbar-field-size)"
                loading={enteringEdit}
                disabled={reloading}
                leftSection={<Icon path={mdiPencilOutline} size={0.82} aria-hidden />}
                onClick={() => void handleEnterEdit()}
              >
                {text('编辑日报', 'Edit report')}
              </Button>
            )}
          </>
        }
      >
        <DateField
          appearance="toolbar"
          aria-label={text('选择日报日期', 'Select report date')}
          className={classes.dateField}
          value={selectedDate}
          maxDate={today}
          presets={datePresets}
          onChange={(next) => {
            if (next && next !== selectedDate) navigateTo(next, selectedUserId)
          }}
          getDayAriaLabel={(day) => {
            const status = dayStatusMap.get(day)
            const parts = [day]
            if (day === today) parts.push(text('今天', 'Today'))
            if (status === 'submitted') parts.push(text('已提交', 'Submitted'))
            else if (status === 'draft') parts.push(text('草稿', 'Draft'))
            return parts.join(' ')
          }}
          getDayAppearance={(day) => ({
            status: dayStatusMap.get(day),
            highlighted: day === today,
          })}
          getDayProps={(day) => {
            const status = dayStatusMap.get(day)
            const hint =
              day > today
                ? text('不能选择未来日期', 'Future dates are unavailable')
                : status === 'submitted'
                  ? text('已提交日报', 'Submitted')
                  : status === 'draft'
                    ? text('有未提交草稿', 'Draft saved')
                    : undefined
            return {
              title: hint,
              'aria-description': hint,
              'aria-current': day === today ? ('date' as const) : undefined,
            }
          }}
        />
        <RefreshButton
          label={text('刷新日报', 'Refresh report')}
          loading={query.isValidating || reloading}
          disabled={enteringEdit}
          onClick={() => refreshRef.current()}
        />
      </WorkspaceToolbar>

      {(route.invalidDate || route.invalidUserId) && (
        <Alert color="orange" variant="light">
          <Group justify="space-between" gap="sm" wrap="wrap">
            <Text size="sm">
              {route.invalidDate
                ? text(
                    `地址中的日期无效或晚于今天，已自动显示 ${selectedDate} 的日报。`,
                    `The date in the URL is invalid or in the future. Showing ${selectedDate} instead.`,
                  )
                : text(
                    '地址中的填报人标识无效，已自动显示本人日报。',
                    'The author parameter in the URL is invalid. Showing your own report instead.',
                  )}
            </Text>
            <Button
              type="button"
              size="xs"
              variant="default"
              onClick={() => navigateTo(selectedDate, selectedUserId)}
            >
              {text('更新地址', 'Clean URL')}
            </Button>
          </Group>
        </Alert>
      )}

      <div className={classes.shell}>
        <ReportSidebar
          users={users}
          loading={phase === 'pending' && users.length === 0}
          daysLoading={phase === 'pending' && knownDays?.userId !== selectedUserId}
          selfId={selfId}
          selectedUserId={selectedUserId}
          selectedDate={selectedDate}
          today={today}
          days={days}
          onSelectUser={(nextUserId) => navigateTo(selectedDate, nextUserId)}
          onSelectDate={(nextDate) => navigateTo(nextDate, selectedUserId)}
        />

        <div className={classes.main}>
          <ReportCanvas
            key={currentKey}
            selfId={selfId}
            today={today}
            language={language}
            data={activeData}
            phase={phase}
            error={editing ? undefined : query.error}
            validating={query.isValidating || reloading}
            reloading={reloading}
            editing={editing}
            onExitEdit={() => {
              setLiveEdit(null)
              void query.mutate()
            }}
            onRefresh={handleRefresh}
            onDraftSaved={handleDraftSaved}
            onSubmitted={handleSubmitted}
            onSelectDate={(nextDate) => navigateTo(nextDate, selectedUserId)}
            onBackToSelf={() => navigateTo(today, selfId)}
            refreshRef={refreshRef}
          />
        </div>
      </div>
    </Stack>
  )
}

interface ReportCanvasProps {
  selfId: string
  today: string
  language: string
  data: DailyReportResponse | undefined
  phase: ReturnType<typeof readPhase>
  error: unknown
  validating: boolean
  reloading: boolean
  editing: boolean
  onExitEdit: () => void
  onRefresh: () => Promise<DailyReportResponse | undefined>
  onDraftSaved: (res: DailyReportSaveResponse, date: string) => void
  onSubmitted: (res: DailyReportSaveResponse, date: string, wasRevision: boolean) => void
  onSelectDate: (date: string) => void
  onBackToSelf: () => void
  refreshRef: RefObject<() => void>
}

function ReportCanvas({
  selfId,
  today,
  language,
  data,
  phase,
  error,
  validating,
  reloading,
  editing,
  onExitEdit,
  onRefresh,
  onDraftSaved,
  onSubmitted,
  onSelectDate,
  onBackToSelf,
  refreshRef,
}: ReportCanvasProps) {
  const text = useBilingualText()
  const editor = useDailyReportEditor({
    data,
    editing,
    reloading,
    onDraftSaved,
    onSubmitted,
  })

  useImperativeHandle(refreshRef, () => () => {
    editor.confirmLeave(() => {
      void onRefresh().then((fresh) => {
        if (fresh) editor.resetFromResponse(fresh)
      })
    })
  })

  if (phase === 'pending') {
    return (
      <PendingRegion minHeight={360}>
        <Stack gap="lg">
          <Skeleton h={56} radius="md" />
          <Skeleton h={120} radius="md" />
          <Skeleton h={140} radius="md" />
        </Stack>
      </PendingRegion>
    )
  }

  if (phase === 'failed') {
    if (isNotFoundError(error)) {
      return (
        <Empty
          appearance="panel"
          title={text('未找到该填报人', 'Report author not found')}
          description={text(
            '该人员不存在或目前没有任何已提交的日报。',
            'This person does not exist or has no submitted daily reports yet.',
          )}
          action={
            <Button type="button" variant="light" size="sm" onClick={onBackToSelf}>
              {text('回到我的日报', 'Back to my report')}
            </Button>
          }
        />
      )
    }
    if (isHttpStatus(error, 400)) {
      return (
        <Empty
          appearance="panel"
          title={text('日期不可用', 'Invalid report date')}
          description={text(
            '只能查看或填写不晚于北京时间今天的日报。',
            'You can only view or write reports up to today (Beijing time).',
          )}
          action={
            <Button type="button" variant="light" size="sm" onClick={onBackToSelf}>
              {text('回到今天', 'Go to today')}
            </Button>
          }
        />
      )
    }
    return <ReadError error={error} retry={() => void onRefresh()} loading={validating} />
  }

  if (!data) return null

  const isSelf = data.userId === selfId
  const author = data.users.find((u) => u.id === data.userId)
  const authorName = displayUserName(author, text('已注销成员', 'Former member'))
  const { full: formattedDate, weekday } = formatDateHeading(data.date, language)
  const isSubmitted = Boolean(data.report?.submittedAt)
  const deadline = data.report?.submittedAt ? editDeadlineDate(data.report.submittedAt) : null
  const latestSubmittedDate = findLatestSubmitted(data.days)
  const previousSubmittedDate = isSelf ? findLatestSubmittedBefore(data.days, data.date) : null

  const handleReloadLatest = () => {
    editor.confirmLeave(() => {
      if (editing) {
        onExitEdit()
      } else {
        void onRefresh().then((fresh) => {
          if (fresh) editor.resetFromResponse(fresh)
        })
      }
    })
  }

  const handleCancelEdit = () => {
    editor.confirmLeave(() => {
      onExitEdit()
    })
  }

  return (
    <Stack gap="lg" miw={0} component="article" aria-label={`${authorName} ${data.date}`}>
      {phase === 'stale' && (
        <ReadError error={error} retry={() => refreshRef.current()} loading={validating} />
      )}

      <header className={classes.docHeader}>
        <div className={classes.docAuthor}>
          <Avatar size={40} radius="xl" aria-hidden>
            {Array.from(authorName)[0]}
          </Avatar>
          <Stack gap={2} miw={0}>
            <Group gap="xs" wrap="wrap">
              <h2 className={classes.docTitle} style={{ margin: 0 }}>
                {authorName}
              </h2>
              {isSelf && (
                <Badge size="sm" variant="light">
                  {text('本人', 'Me')}
                </Badge>
              )}
            </Group>
            <Group gap="xs" wrap="wrap" className={classes.docDate}>
              <time dateTime={data.date}>{formattedDate}</time>
              {weekday && <span>{weekday}</span>}
              {data.date === today && (
                <Badge size="xs" variant="light">
                  {text('今天', 'Today')}
                </Badge>
              )}
            </Group>
          </Stack>
        </div>

        <div className={classes.docStatusColumn}>
          <Group gap="xs" wrap="wrap" justify="flex-end">
            {editor.mode === 'edit' ? (
              <Badge
                size="md"
                variant="light"
                leftSection={<Icon path={mdiPencilOutline} size={0.68} aria-hidden />}
              >
                {text('编辑中', 'Editing')}
              </Badge>
            ) : isSubmitted ? (
              <>
                <Badge
                  size="md"
                  variant="light"
                  color="teal"
                  leftSection={<Icon path={mdiCheckCircleOutline} size={0.68} aria-hidden />}
                >
                  {text('已提交', 'Submitted')}
                </Badge>
                {isSelf && !data.canEdit && (
                  <Badge
                    size="md"
                    variant="light"
                    color="gray"
                    leftSection={<Icon path={mdiLockOutline} size={0.66} aria-hidden />}
                  >
                    {text('已锁定', 'Locked')}
                  </Badge>
                )}
              </>
            ) : isSelf ? (
              <Badge
                size="md"
                variant="light"
                color={data.report ? 'orange' : 'gray'}
                leftSection={
                  data.report ? <Icon path={mdiPencilCircleOutline} size={0.68} aria-hidden /> : undefined
                }
              >
                {data.report ? text('草稿', 'Draft') : text('待填写', 'Not started')}
              </Badge>
            ) : (
              <Badge size="md" variant="light" color="gray">
                {text('未提交', 'Not submitted')}
              </Badge>
            )}
          </Group>

          {isSubmitted && data.report?.submittedAt && (
            <Text size="xs" c="dimmed" ta="right">
              {text('提交于 ', 'Submitted ')}
              <time dateTime={data.report.submittedAt}>{formatDateTime(data.report.submittedAt)}</time>
              {data.report.updatedAt !== data.report.submittedAt && (
                <>
                  {' · '}
                  {text('更新于 ', 'Updated ')}
                  <time dateTime={data.report.updatedAt}>{formatDateTime(data.report.updatedAt)}</time>
                </>
              )}
              {isSelf && data.canEdit && deadline && (
                <>
                  {' · '}
                  {text(`可修改至 ${deadline}`, `Editable until ${deadline}`)}
                </>
              )}
            </Text>
          )}
        </div>
      </header>

      {editor.mode === 'read' ? (
        <ReportReader
          report={data.report}
          followUps={data.followUps}
          isSelf={isSelf}
          authorName={authorName}
          date={data.date}
          latestSubmittedDate={latestSubmittedDate}
          onSelectDate={onSelectDate}
        />
      ) : (
        <ReportEditor
          mode={editor.mode}
          reloading={reloading}
          selfId={selfId}
          followUps={data.followUps}
          previousSubmittedDate={previousSubmittedDate}
          draft={editor.draft}
          dirty={editor.dirty}
          lastSavedAt={editor.lastSavedAt}
          autoSaveStatus={editor.autoSaveStatus}
          submitting={editor.submitting}
          saveError={editor.saveError}
          authExpired={editor.authExpired}
          conflict={editor.conflict}
          fieldErrors={editor.fieldErrors}
          onChangeField={editor.updateField}
          onRetryDraftSave={editor.retryDraftSave}
          onReloadLatest={handleReloadLatest}
          onCancelEdit={handleCancelEdit}
          onSubmit={editor.submitReport}
        />
      )}
    </Stack>
  )
}
