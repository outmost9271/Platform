import axios from 'axios'
import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { chinaClock, type ReportCalendar } from '../model/reportGuidance'
import { reportAccessDenied } from '../api/reportsApi'

async function readCalendar(url: string, userId: string) {
  try {
    const calendar = (await axios.get<ReportCalendar>(url)).data
    if (!Number.isFinite(calendar.serverTime) || !calendar.workdays || typeof calendar.registrationDate !== 'string')
      throw new Error('Invalid report calendar response')
    return { calendar, userId, origin: performance.timeOrigin, receivedAt: performance.now() }
  } catch (error) {
    if (reportAccessDenied(error)) return null
    throw error
  }
}

export function useReportCalendar(userId: string | null, visibleYear?: number) {
  const { data, mutate } = useSWR(
    userId ? [`/api/reports/calendar${visibleYear ? `?year=${visibleYear}` : ''}`, userId] as const : null,
    ([url, owner]) => readCalendar(url, owner),
    { keepPreviousData: false, refreshInterval: 60_000, errorRetryInterval: 30_000 }
  )
  // A year change can hit an older cache entry. Only advance from this document's newest server sample.
  const [sample, setSample] = useState<NonNullable<typeof data>>()
  const current = data && data.origin === performance.timeOrigin && data.userId === userId ? data : undefined
  if (sample && (data === null || sample.userId !== userId)) setSample(undefined)
  else if (current && (!sample || current.receivedAt > sample.receivedAt)) setSample(current)
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    const tick = () => setNow(performance.now())
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [])
  const clock = sample && chinaClock(sample.calendar.serverTime + Math.max(0, now - sample.receivedAt))
  return { calendar: current?.calendar ?? sample?.calendar, clock, denied: data === null, refreshCalendar: mutate }
}
