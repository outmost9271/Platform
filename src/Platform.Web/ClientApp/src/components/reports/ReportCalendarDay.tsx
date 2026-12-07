import { mdiAlertCircleOutline, mdiCheckCircleOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import classes from '@Styles/DailyReports.module.css'
import type { CalendarStatus } from './reportCalendarStatus'

export function ReportCalendarDay({
  day,
  status,
  today,
  weekly,
}: {
  day: string
  status?: CalendarStatus
  today?: string
  weekly?: boolean
}) {
  return (
    <span className={classes.calendarDay}>
      <span
        data-calendar-number
        className={[classes.calendarNumber, weekly && day === today && classes.weekPickerToday]
          .filter(Boolean)
          .join(' ')}
      >
        {Number(day.slice(-2))}
      </span>
      {status && (
        <span className={classes.calendarStatus} data-status={status} aria-hidden="true">
          <Icon path={status === 'submitted' ? mdiCheckCircleOutline : mdiAlertCircleOutline} size="1rem" />
        </span>
      )}
    </span>
  )
}
