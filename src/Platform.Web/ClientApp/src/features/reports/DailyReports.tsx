import { Avatar, Button, Group, SegmentedControl, Text } from '@mantine/core'
import { mdiCalendarBlankOutline, mdiCalendarWeekOutline, mdiChevronDown, mdiChevronUp, mdiInboxOutline } from '@mdi/js'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { Empty } from '@Shared/ui/Empty'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { SearchInput } from '@Shared/ui/SearchInput'
import { Icon } from '@mdi/react'
import { type ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useUser } from '@App/session/useUser'
import classes from './DailyReports.module.css'
import { ReportActions, ReportDeleteDialog } from './components/DailyReportActions'
import { DailyReportComposer, ReportComposerPlaceholder, type DailyReportComposerHandle } from './components/DailyReportComposer'
import { ReportFollowUps } from './components/ReportFollowUps'
import { copyReportSelection } from './model/reportClipboard'
import { formatReportDate, formatReportRange, reportPeriodStart } from './model/reportDates'
import type { ReportListMode, ReportMode } from './model/reportModes'
import { compareReports, reportAccessDenied, type ReportEntry } from './api/reportsApi'
import { useReportWorkspace } from './hooks/useReportWorkspace'

const listTitles: Record<ReportListMode, string> = {
  daily: 'common.tab.daily_report',
  weekly: 'common.tab.weekly_report',
  all: 'common.tab.reports',
}

const reportKey = ({ mode, date, author }: ReportEntry) => `${mode}-${date}-${author.id}`

function getAuthorGroups(reports: readonly ReportEntry[]) {
  const groups: { report: ReportEntry; striped: boolean }[][] = []
  reports.forEach((report, index) => {
    const entry = { report, striped: index % 2 === 0 }
    const previous = groups.at(-1)
    if (previous && previous[0].report.author.id === report.author.id) previous.push(entry)
    else groups.push([entry])
  })
  return groups
}

function ReportItem({
  report,
  authorHeading,
  striped,
  isToday,
  showType,
  followUp,
  actions,
}: {
  report: ReportEntry
  authorHeading: string
  striped: boolean
  isToday: boolean
  showType: boolean
  followUp?: string
  actions?: ReactNode
}) {
  const { t } = useTranslation()
  const weekly = report.mode === 'weekly'
  const goalLabel = t(weekly ? 'reports.this_week_goal' : 'reports.today_goal')

  return (
    <article className={classes.report} aria-labelledby={authorHeading} data-striped={striped || undefined}>
      <header className={classes.reportHeader}>
        {showType && <span className={classes.reportType}>{t(listTitles[report.mode])}</span>}
        <time dateTime={report.date} className={classes.date} lang="zh-CN" aria-current={isToday ? 'date' : undefined}>
          <Icon path={weekly ? mdiCalendarWeekOutline : mdiCalendarBlankOutline} size="1em" aria-hidden="true" />
          {weekly ? formatReportRange(report.date, report.endDate) : formatReportDate(report.date)}
        </time>
      </header>

      <div className={classes.details}>
        <section className={classes.field}>
          <h3>{goalLabel}</h3>
          <p className={classes.text}>{report.currentGoal}</p>
        </section>
        {followUp?.trim() && (
          <section className={classes.field}>
            <h3>{t('reports.follow_ups')}</h3>
            <ReportFollowUps content={followUp} />
          </section>
        )}
        <section className={classes.field}>
          <h3>{t(weekly ? 'reports.next_week_goal' : 'reports.tomorrow_goal')}</h3>
          <p className={classes.text}>{report.nextGoal}</p>
        </section>
        {actions}
      </div>
    </article>
  )
}

interface ReportsWorkspaceProps {
  listMode: ReportListMode
  composerMode: ReportMode
  onSelectListMode: (mode: ReportListMode) => void
  onSelectComposerMode: (mode: ReportMode) => void
}

export function ReportsWorkspace(props: ReportsWorkspaceProps) {
  const { user, error, mutate } = useUser()
  const anonymous = reportAccessDenied(error)
  const unavailable = Boolean(error && !anonymous)
  const [lastOwner, setLastOwner] = useState<string | null>(null)
  const userId = anonymous ? null : unavailable ? lastOwner : (user?.userId ?? null)
  if (lastOwner !== userId) setLastOwner(userId)
  return (
    <ReportFeed
      {...props}
      key={userId ?? 'preview'}
      userId={userId}
      anonymous={anonymous}
      sessionUnavailable={unavailable}
      refreshSession={() => mutate()}
    />
  )
}

function ReportFeed({
  listMode, composerMode, onSelectListMode, onSelectComposerMode, userId, anonymous, sessionUnavailable, refreshSession,
}: ReportsWorkspaceProps & {
  userId: string | null
  anonymous: boolean
  sessionUnavailable: boolean
  refreshSession: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const composerRef = useRef<DailyReportComposerHandle>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [authorQuery, setAuthorQuery] = useState('')
  const [selection, setSelection] = useState<Record<ReportMode, string>>()
  const [visibleYear, setVisibleYear] = useState<number>()
  const [deleting, setDeleting] = useState<string>()
  const [retrying, setRetrying] = useState(false)
  const { workspace, calendar, clock, error, denied, mutate, isValidating, calendarDenied, refreshCalendar } =
    useReportWorkspace(userId, Boolean(userId || anonymous), visibleYear)
  // Pin the initial selection: a midnight refresh must never silently move an active draft.
  if (workspace && !selection) setSelection({ daily: workspace.today, weekly: workspace.today })
  if (denied && selection) setSelection(undefined)
  const writeBlocked = denied || sessionUnavailable || Boolean(error)
  const writeIssue = writeBlocked
    ? t(denied ? 'reports.login_required' : sessionUnavailable ? 'reports.session_failed' : 'reports.load_failed')
    : undefined
  const retry = async () => {
    setRetrying(true)
    try {
      await Promise.all([
        (sessionUnavailable || denied) && refreshSession(),
        calendarDenied && refreshCalendar(),
        (error || denied) && mutate(),
      ])
    } finally {
      setRetrying(false)
    }
  }
  const retryNotice = writeBlocked && (
    <RetryNotice appearance="quiet" retryLabel={t('common.button.retry')} loading={retrying || isValidating}
      onRetry={() => void retry()}>
      {writeIssue}
    </RetryNotice>
  )
  const onDenied = () => void mutate(null, { revalidate: false })
  const allReports = workspace?.reports ?? []
  const authorFilter = authorQuery.trim().toLowerCase()
  const reports = allReports.filter(
    (report) =>
      (listMode === 'all' || report.mode === listMode) &&
      (!authorFilter || report.author.name.toLowerCase().includes(authorFilter))
  )
  const ownReports = allReports.filter((report) => report.author.id === userId)
  const today = workspace?.today
  const selected = selection?.[composerMode]
  const selectedDate = today && selected && selected <= today ? selected : today
  const selectedPeriod = selectedDate && reportPeriodStart(composerMode, selectedDate)
  const currentPeriods = today && { daily: today, weekly: reportPeriodStart('weekly', today) }

  const deleteTarget = deleting ? ownReports.find((report) => reportKey(report) === deleting) : undefined
  if (deleting && !deleteTarget) setDeleting(undefined)

  const onSelectDate = (mode: ReportMode, date: string) => {
    setVisibleYear(Number(date.slice(0, 4)))
    setSelection((previous) => previous && { ...previous, [mode]: date })
  }

  const onSubmitted = (created: ReportEntry) =>
    mutate(
      (current) => {
        if (!current) return current
        const key = reportKey(created)
        const previous = current.reports.find((report) => reportKey(report) === key)
        const row = created.followUp === undefined ? { ...created, followUp: previous?.followUp } : created
        const reports = [row, ...current.reports.filter((report) => reportKey(report) !== key)].sort(compareReports)
        return { ...current, reports }
      },
      { revalidate: false }
    )

  const onDeleted = (deleted: ReportEntry) =>
    mutate(
      (current) =>
        current && {
          ...current,
          reports: current.reports.filter((report) => reportKey(report) !== reportKey(deleted)),
        },
      { revalidate: false }
    )

  return (
    <section
      className={classes.feed}
      aria-labelledby="reports-feed-title"
      data-list-mode={listMode}
      data-filters-open={filtersOpen || undefined}
      onCopy={(event) => copyReportSelection(event.nativeEvent, event.currentTarget)}
    >
      <WorkspaceToolbar className={classes.feedHeader} gap="xs">
        <div className={classes.feedHeading}>
          <h2 id="reports-feed-title">{t(listTitles[listMode])}</h2>
          <Button
            type="button"
            variant="subtle"
            color="gray"
            px={6}
            className={classes.feedFilter}
            h="var(--app-toolbar-field-size)"
            rightSection={<Icon path={filtersOpen ? mdiChevronUp : mdiChevronDown} size="1em" aria-hidden="true" />}
            aria-expanded={filtersOpen}
            aria-controls="reports-filter-panel"
            onClick={() => setFiltersOpen((current) => !current)}
          >
            {t(authorFilter ? 'reports.view.filtered' : 'reports.view.filter')}
          </Button>
        </div>
        <SegmentedControl<ReportListMode>
          h="var(--app-toolbar-field-size)"
          aria-label={t('reports.view.scope')}
          value={listMode}
          onChange={onSelectListMode}
          data={[
            { value: 'all', label: t('reports.view.all') },
            { value: 'daily', label: t('reports.view.daily') },
            { value: 'weekly', label: t('reports.view.weekly') },
          ]}
        />
        {workspace?.followUpPending && (
          <Text role="note" size="sm" c="dimmed">{t('reports.follow_up_notice')}</Text>
        )}
      </WorkspaceToolbar>
      <div id="reports-filter-panel" className={classes.filterPanel} hidden={!filtersOpen}>
        <Group gap="xs" wrap="nowrap">
          <SearchInput
            placeholder={t('reports.view.search_author')}
            value={authorQuery}
            onChange={(event) => setAuthorQuery(event.currentTarget.value)}
            miw={0}
            w="20rem"
          />
          <Button type="button" variant="default" h="var(--app-toolbar-field-size)" disabled={!authorQuery} onClick={() => setAuthorQuery('')}>
            {t('reports.view.clear')}
          </Button>
        </Group>
      </div>
      {workspace && selectedDate ? (
        <DailyReportComposer
          ref={composerRef}
          workspace={workspace}
          writeIssue={writeIssue}
          retryNotice={retryNotice}
          refreshing={isValidating}
          calendar={calendar}
          clock={clock}
          onCalendarYearChange={setVisibleYear}
          mode={composerMode}
          ownReports={ownReports}
          selectedDate={selectedDate}
          onSelectDate={onSelectDate}
          onSelectMode={onSelectComposerMode}
          onSubmitted={onSubmitted}
          onRefresh={() => mutate()}
          onDeleted={onDeleted}
          onDenied={onDenied}
        />
      ) : <ReportComposerPlaceholder pending={!writeBlocked} />}
      <div className={classes.feedList} aria-busy={!workspace && !writeBlocked}>
        {retryNotice}
        {workspace && !reports.length &&
          (!userId ? (
            <Text size="sm" c="dimmed" px="md" role="status">{t('reports.login_required')}</Text>
          ) : (
            <Empty
              className={classes.emptyState}
              fontSize="sm"
              illustration={<Icon path={mdiInboxOutline} size={2} aria-hidden="true" />}
              description={
                <span className={classes.emptyStateLabel}>
                  {t(authorFilter ? 'reports.view.no_matches' : 'reports.empty')}
                </span>
              }
            />
          ))}
        {getAuthorGroups(reports).map((entries) => {
          const first = entries[0].report
          const { author } = first
          const id = reportKey(first)
          const authorHeading = `${id}-author`
          return (
            <section key={id} className={classes.authorGroup} aria-labelledby={authorHeading}>
              <header className={classes.authorHeader}>
                <Avatar src={author.avatarUrl ?? undefined} size={42} radius={0} aria-hidden="true">
                  {Array.from(author.name)[0]}
                </Avatar>
                <div className={classes.author}>
                  <h2 id={authorHeading}>{author.name}</h2>
                  {author.position?.trim() && <p>{author.position}</p>}
                </div>
              </header>
              <ol className={classes.entries}>
                {entries.map(({ report, striped }) => (
                  <li key={reportKey(report)}>
                    <ReportItem
                      report={report}
                      authorHeading={authorHeading}
                      striped={striped}
                      isToday={Boolean(currentPeriods && report.date === currentPeriods[report.mode])}
                      showType={listMode === 'all'}
                      followUp={report.followUp ?? workspace?.followUp}
                      actions={
                        report.author.id === userId &&
                        workspace?.requestToken && (
                          <ReportActions
                            report={report}
                            disabled={writeBlocked}
                            editDisabled={composerMode === report.mode && report.date === selectedPeriod}
                            onEdit={() => composerRef.current?.openReport(report)}
                            onDelete={() => setDeleting(reportKey(report))}
                          />
                        )
                      }
                    />
                  </li>
                ))}
              </ol>
            </section>
          )
        })}
      </div>
      {workspace?.requestToken && (
        <ReportDeleteDialog report={deleteTarget} requestToken={workspace.requestToken} writeIssue={writeIssue}
          onClose={() => setDeleting(undefined)} onDeleted={onDeleted} onDenied={onDenied} />
      )}
    </section>
  )
}
