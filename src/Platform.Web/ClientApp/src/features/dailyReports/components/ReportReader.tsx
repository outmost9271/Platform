import { Button, Stack } from '@mantine/core'
import { mdiHistory, mdiNoteTextOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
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
  latestSubmittedDate: string | null
  onSelectDate: (date: string) => void
}

export function ReportReader({
  report,
  followUps,
  isSelf,
  authorName,
  date,
  latestSubmittedDate,
  onSelectDate,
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
            ? text('当前日期没有可显示的日报记录。', 'No report is available for this date.')
            : text(
                `${authorName} 在 ${date} 没有已提交的日报。`,
                `${authorName} has not submitted a daily report for ${date}.`,
              )
        }
        action={
          latestSubmittedDate && latestSubmittedDate !== date ? (
            <Button
              type="button"
              variant="light"
              size="sm"
              leftSection={<Icon path={mdiHistory} size={0.82} aria-hidden />}
              onClick={() => onSelectDate(latestSubmittedDate)}
            >
              {text(`查看最近一篇（${latestSubmittedDate}）`, `View latest (${latestSubmittedDate})`)}
            </Button>
          ) : undefined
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
