import { expect, it } from 'vitest'
import { formatReportRange, getReportWeek } from './reportDates'
import { weeklyReportExamples, weeklyReportReferenceExamples } from './weeklyReportExamples'

it('groups Monday to Sunday even when the week spans two months or years', () => {
  expect(getReportWeek('2026-12-03')).toEqual({ start: '2026-11-30', end: '2026-12-06' })
  expect(getReportWeek('2026-12-06')).toEqual({ start: '2026-11-30', end: '2026-12-06' })
  expect(formatReportRange('2026-12-28', '2027-01-03')).toBe('2026年12月28日 – 2027年01月03日')
})

it('provides distinct weekly examples and multiple reference types in the weekly editor', () => {
  expect(weeklyReportExamples).toHaveLength(8)
  const authorWeeks = new Set(weeklyReportExamples.map(({ author, weekStart }) => `${author.id}:${weekStart}`))
  expect(authorWeeks.size).toBe(8)
  for (const { weekStart, date } of weeklyReportExamples) {
    expect(getReportWeek(weekStart)).toEqual({ start: weekStart, end: date })
  }
  expect(new Set(weeklyReportReferenceExamples('2026-11-30').map(({ source }) => source)).size).toBe(3)
})
