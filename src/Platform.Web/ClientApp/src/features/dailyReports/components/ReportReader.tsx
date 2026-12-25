import { Stack } from '@mantine/core'
import { mdiNoteTextOutline } from '@mdi/js'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { Empty } from '@Shared/ui/Empty'
import type { DailyReportFollowUp, DailyReportRecord } from '../api/dailyReportsApi'
import { FollowUpReferences } from './FollowUpReferences'
import classes from '../DailyReports.module.css'

interface ReportReaderProps {
  report: DailyReportRecord | null
  followUps: DailyReportFollowUp[]
  isSelf: boolean
  authorName: string
  date: string
}

export function ReportReader({
  report,
  followUps,
  isSelf,
  authorName,
  date,
}: ReportReaderProps) {
  const text = useBilingualText()

  if (!report || !report.submittedAt) {
    return (
      <Empty
        appearance="panel"
        mdiPath={mdiNoteTextOutline}
        title={text('当日没有已提交的日报', 'No submitted report for this date')}
        description={
          isSelf
            ? text(
                `您在 ${date} 尚未提交日报。如需填写或提交，请切换到上方的「提交日报」。`,
                `You have not submitted a daily report for ${date}. Switch to "Submit report" above to write one.`,
              )
            : text(
                `${authorName} 在 ${date} 没有已提交的日报。`,
                `${authorName} has not submitted a daily report for ${date}.`,
              )
        }
      />
    )
  }

  return (
    <Stack gap="xl" miw={0}>
      <Stack gap="lg" miw={0} component="section" aria-label={text('今日结果', "Today's results")}>
        <div className={classes.sectionHeading}>
          <h3 className={classes.sectionTitle} style={{ margin: 0 }}>
            {text('今日结果', "Today's results")}
          </h3>
        </div>

        <FollowUpReferences items={followUps} live={false} />

        <div className={classes.readBlock}>
          <span className={classes.subTitle}>{text('其他工作', 'Other work')}</span>
          {report.otherWork.trim() ? (
            <p className={classes.prose}>{report.otherWork}</p>
          ) : (
            <p className={classes.proseEmpty}>{text('无', 'None')}</p>
          )}
        </div>

        <div className={classes.readBlock}>
          <span className={classes.subTitle}>{text('当日复盘', 'Daily review')}</span>
          <p className={classes.prose}>{report.review}</p>
        </div>
      </Stack>

      <Stack gap="sm" miw={0} component="section" aria-label={text('明日目标', "Tomorrow's goals")}>
        <div className={classes.sectionHeading}>
          <h3 className={classes.sectionTitle} style={{ margin: 0 }}>
            {text('明日目标', "Tomorrow's goals")}
          </h3>
        </div>
        <div className={classes.readBlock}>
          <p className={classes.prose}>{report.tomorrow}</p>
        </div>
      </Stack>
    </Stack>
  )
}
