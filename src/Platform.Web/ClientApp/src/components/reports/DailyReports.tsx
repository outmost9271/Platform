import { Avatar, Button, Group, SegmentedControl, Text } from '@mantine/core'
import { mdiCalendarBlankOutline, mdiCalendarWeekOutline, mdiChevronDown, mdiChevronUp, mdiInboxOutline } from '@mdi/js'
import { Empty } from '@Components/Empty'
import { SearchInput } from '@Components/ui/SearchInput'
import { Icon } from '@mdi/react'
import { type ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useUser } from '@Hooks/useUser'
import classes from '@Styles/DailyReports.module.css'
import { ReportActions } from './DailyReportActions'
import { DailyReportComposer, type DailyReportComposerHandle } from './DailyReportComposer'
import { ReportFollowUps } from './ReportFollowUps'
import { copyReportSelection } from './reportClipboard'
import { formatReportDate, formatReportRange, reportPeriodStart } from './reportDates'
import type { ReportListMode, ReportMode } from './reportModes'
import { compareReports, type ReportEntry } from './reportsApi'
import { useReportWorkspace } from './useReportWorkspace'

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

export function ReportsWorkspace({
  listMode,
  composerMode,
  onSelectListMode,
  onSelectComposerMode,
}: {
  listMode: ReportListMode
  composerMode: ReportMode
  onSelectListMode: (mode: ReportListMode) => void
  onSelectComposerMode: (mode: ReportMode) => void
}) {
  const { t } = useTranslation()
  const composerRef = useRef<DailyReportComposerHandle>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [authorQuery, setAuthorQuery] = useState('')
  const { user, error: sessionError } = useUser()
  const userId = sessionError ? null : (user?.userId ?? null)
  const [selection, setSelection] = useState<{ userId: string | null; dates: Partial<Record<ReportMode, string>> }>()
  const [visibleYear, setVisibleYear] = useState<number>()
  const { workspace, calendar, clock, error, mutate } = useReportWorkspace(
    userId,
    Boolean(user || sessionError),
    visibleYear
  )
  // Pin the initial selection: a midnight refresh must never silently move an active draft.
  const [openedOn, setOpenedOn] = useState<{ userId: string | null; date: string }>()
  if (workspace?.today && openedOn?.userId !== userId) {
    const initialDate = workspace.today
    setOpenedOn({ userId, date: initialDate })
    setSelection({ userId, dates: { daily: initialDate, weekly: initialDate } })
  }
  const allReports = workspace?.reports ?? []
  const authorFilter = authorQuery.trim().toLowerCase()
  const reports = allReports.filter(
    (report) =>
      (listMode === 'all' || report.mode === listMode) &&
      (!authorFilter || report.author.name.toLowerCase().includes(authorFilter))
  )
  const ownReports = allReports.filter((report) => report.author.id === userId)
  const today = workspace?.today
  const selected = selection?.userId === userId ? selection.dates[composerMode] : undefined
  const selectedDate = today && selected && selected <= today ? selected : today
  const selectedPeriod = selectedDate && reportPeriodStart(composerMode, selectedDate)
  const currentPeriods = today && { daily: today, weekly: reportPeriodStart('weekly', today) }

  const onSelectDate = (mode: ReportMode, date: string) => {
    setVisibleYear(Number(date.slice(0, 4)))
    setSelection((previous) => ({
      userId,
      dates: { ...(previous?.userId === userId ? previous.dates : {}), [mode]: date },
    }))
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
      <header className={classes.feedHeader}>
        <div className={classes.feedHeading}>
          <h1 id="reports-feed-title">{t(listTitles[listMode])}</h1>
          <Button
            type="button"
            variant="subtle"
            color="gray"
            px={6}
            className={classes.feedFilter}
            rightSection={<Icon path={filtersOpen ? mdiChevronUp : mdiChevronDown} size="1em" aria-hidden="true" />}
            aria-expanded={filtersOpen}
            aria-controls="reports-filter-panel"
            onClick={() => setFiltersOpen((current) => !current)}
          >
            {t(authorFilter ? 'reports.view.filtered' : 'reports.view.filter')}
          </Button>
        </div>
        <SegmentedControl<ReportListMode>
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
      </header>
      <div id="reports-filter-panel" className={classes.filterPanel} hidden={!filtersOpen}>
        <Group gap="xs" wrap="nowrap">
          <SearchInput
            placeholder={t('reports.view.search_author')}
            value={authorQuery}
            onChange={(event) => setAuthorQuery(event.currentTarget.value)}
            miw={0}
            w="20rem"
          />
          <Button type="button" variant="default" h={40} disabled={!authorQuery} onClick={() => setAuthorQuery('')}>
            {t('reports.view.clear')}
          </Button>
        </Group>
      </div>
      <DailyReportComposer
        key={userId ?? 'preview'}
        ref={composerRef}
        workspace={workspace}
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
      />
      <div className={classes.feedList} aria-busy={!workspace && !error}>
        {!reports.length &&
          (error || !workspace || !userId ? (
            <Text size="sm" c="dimmed" px="md" role={error ? 'alert' : 'status'}>
              {t(error ? 'reports.load_failed' : !workspace ? 'reports.loading' : 'reports.login_required')}
            </Text>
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
                            requestToken={workspace.requestToken}
                            editDisabled={composerMode === report.mode && report.date === selectedPeriod}
                            onEdit={() => composerRef.current?.openReport(report)}
                            onDeleted={onDeleted}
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
    </section>
  )
}
