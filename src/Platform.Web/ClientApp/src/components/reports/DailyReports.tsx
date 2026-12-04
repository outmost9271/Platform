import { Avatar } from '@mantine/core'
import { mdiCalendarBlankOutline, mdiCalendarWeekOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '@Styles/DailyReports.module.css'
import { DailyReportComposer } from './DailyReportComposer'
import { ReportFollowUps } from './ReportFollowUps'
import { ReportModeSwitch } from './ReportModeSwitch'
import { copyReportSelection } from './reportClipboard'
import { formatReportDate, formatReportRange } from './reportDates'
import { reportEntriesThrough, type DisplayReport } from './reportList'
import { nextReportListMode, type ReportListMode, type ReportMode } from './reportModes'

const listTitles: Record<ReportListMode, string> = {
  daily: 'common.tab.daily_report',
  weekly: 'common.tab.weekly_report',
  all: 'common.tab.reports',
}

function localDate() {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

function getAuthorGroups(reports: readonly DisplayReport[]) {
  const groups: { report: DisplayReport; striped: boolean }[][] = []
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
}: {
  report: DisplayReport
  authorHeading: string
  striped: boolean
  isToday: boolean
  showType: boolean
}) {
  const { t } = useTranslation()

  return (
    <article className={classes.report} aria-labelledby={authorHeading} data-striped={striped || undefined}>
      <header className={classes.reportHeader}>
        {showType && <span className={classes.reportType}>{t(listTitles[report.weekStart ? 'weekly' : 'daily'])}</span>}
        <time dateTime={report.date} className={classes.date} lang="zh-CN" aria-current={isToday ? 'date' : undefined}>
          <Icon
            path={report.weekStart ? mdiCalendarWeekOutline : mdiCalendarBlankOutline}
            size="1em"
            aria-hidden="true"
          />
          {report.weekStart ? formatReportRange(report.weekStart, report.date) : formatReportDate(report.date)}
        </time>
      </header>

      <div className={classes.details}>
        <section className={classes.field}>
          <h3>{t(report.weekStart ? 'reports.this_week_goal' : 'reports.today_goal')}</h3>
          <p className={classes.text}>{report.todayGoal}</p>
        </section>
        <section className={classes.field}>
          <h3>{t('reports.follow_ups')}</h3>
          <ReportFollowUps items={report.followUps} />
        </section>
        <section className={classes.field}>
          <h3>{t(report.weekStart ? 'reports.next_week_goal' : 'reports.tomorrow_goal')}</h3>
          <p className={classes.text}>{report.tomorrowGoal}</p>
        </section>
      </div>
    </article>
  )
}

export function ReportsWorkspace({
  listMode,
  composerMode,
  onToggleList,
  onToggleComposer,
}: {
  listMode: ReportListMode
  composerMode: ReportMode
  onToggleList: () => void
  onToggleComposer: () => void
}) {
  const { t } = useTranslation()
  const [today, setToday] = useState(localDate)

  useEffect(() => {
    const refresh = () => setToday(localDate())
    const timer = window.setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  const reports = reportEntriesThrough(listMode, today)

  return (
    <section
      className={classes.feed}
      aria-labelledby="reports-feed-title"
      data-list-mode={listMode}
      onCopy={(event) => copyReportSelection(event.nativeEvent, event.currentTarget)}
    >
      <header className={classes.feedHeader}>
        <ReportModeSwitch target={nextReportListMode[listMode]} onToggle={onToggleList} />
        <h1 id="reports-feed-title">{t(listTitles[listMode])}</h1>
      </header>
      <DailyReportComposer today={today} mode={composerMode} onToggle={onToggleComposer} />
      <div className={classes.feedList}>
        {getAuthorGroups(reports).map((entries) => {
          const { id, author } = entries[0].report
          const authorHeading = `${id}-author`
          return (
            <section key={id} className={classes.authorGroup} aria-labelledby={authorHeading}>
              <header className={classes.authorHeader}>
                <Avatar src={author.avatarUrl} size={42} radius={0} aria-hidden="true">
                  {Array.from(author.name)[0]}
                </Avatar>
                <div className={classes.author}>
                  <h2 id={authorHeading}>{author.name}</h2>
                  <p>{author.position}</p>
                </div>
              </header>
              <ol className={classes.entries}>
                {entries.map(({ report, striped }) => (
                  <li key={report.id}>
                    <ReportItem
                      report={report}
                      authorHeading={authorHeading}
                      striped={striped}
                      isToday={report.date === today}
                      showType={listMode === 'all'}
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
