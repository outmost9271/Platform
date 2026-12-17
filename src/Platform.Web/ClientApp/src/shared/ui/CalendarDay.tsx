import { mdiAlertCircleOutline, mdiCheckCircleOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import classes from '@Shared/styles/CalendarDay.module.css'

export type CalendarDayStatus = 'submitted' | 'missing'

/** The caller computes status and today highlighting; this component only paints them. */
export function CalendarDay({
  day,
  status,
  highlighted = false,
}: {
  day: string
  status?: CalendarDayStatus
  highlighted?: boolean
}) {
  return (
    <span className={classes.day}>
      <span data-calendar-number className={[classes.number, highlighted && classes.today].filter(Boolean).join(' ')}>
        {Number(day.slice(-2))}
      </span>
      {status && (
        <span className={classes.status} data-status={status} aria-hidden="true">
          <Icon path={status === 'submitted' ? mdiCheckCircleOutline : mdiAlertCircleOutline} size="1rem" />
        </span>
      )}
    </span>
  )
}
