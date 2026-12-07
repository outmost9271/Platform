import axios from 'axios'
import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { chinaClock, type ReportCalendar } from './reportGuidance'

export function useReportCalendar(userId: string | null, visibleYear?: number) {
  const { data } = useSWR(
    userId ? [`/api/reports/calendar${visibleYear ? `?year=${visibleYear}` : ''}`, userId] : null,
    async ([url]) => {
      const calendar = (await axios.get<ReportCalendar>(url)).data
      if (!Number.isFinite(calendar.serverTime) || !calendar.workdays || typeof calendar.trackingStart !== 'string')
        throw new Error('Invalid report calendar response')
      return { calendar, receivedAt: performance.now() }
    },
    { refreshInterval: 60_000, errorRetryInterval: 30_000 }
  )
  const [now, setNow] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const clock = data && chinaClock(data.calendar.serverTime + Math.max(0, now - data.receivedAt))
  return { calendar: data?.calendar, clock }
}
