import { expect, it } from 'vitest'
import { formatReportRange, getReportWeek } from './reportDates'

it('按周一到周日划分周报周期，跨年时显示两端的年份', () => {
  expect(getReportWeek('2026-12-03')).toEqual({ start: '2026-11-30', end: '2026-12-06' })
  expect(getReportWeek('2027-01-03')).toEqual({ start: '2026-12-28', end: '2027-01-03' })
  expect(formatReportRange('2026-12-28', '2027-01-03')).toBe('2026年12月28日 – 2027年01月03日')
})
