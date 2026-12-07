import { CalendarDay } from '@Components/ui/CalendarDay'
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
  return <CalendarDay day={day} status={status} highlighted={weekly && day === today} />
}
