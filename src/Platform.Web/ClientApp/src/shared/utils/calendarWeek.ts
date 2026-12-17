import dayjs from 'dayjs'

export function getCalendarWeek(date: string) {
  const value = dayjs(date)
  const monday = value.subtract((value.day() + 6) % 7, 'day')
  return { start: monday.format('YYYY-MM-DD'), end: monday.add(6, 'day').format('YYYY-MM-DD') }
}
