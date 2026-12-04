import { expect, it } from 'vitest'
import { reportEntriesThrough } from './reportList'
import { nextReportListMode, nextReportMode, readReportListMode } from './reportModes'

it('cycles the list through three views without changing the two editor modes', () => {
  expect(readReportListMode(null)).toBe('daily')
  expect(readReportListMode('all')).toBe('all')
  expect(nextReportListMode).toEqual({ daily: 'weekly', weekly: 'all', all: 'daily' })
  expect(nextReportMode).toEqual({ daily: 'weekly', weekly: 'daily' })
})

it('shows both types newest first in the combined view', () => {
  const entries = reportEntriesThrough('all', '2026-12-03')
  expect(entries).toHaveLength(68)
  expect(entries.filter((report) => report.weekStart)).toHaveLength(8)
  expect(entries.filter((report) => !report.weekStart)).toHaveLength(60)
  expect(entries.map(({ date }) => date)).toEqual(
    entries
      .map(({ date }) => date)
      .sort()
      .reverse()
  )
  expect(reportEntriesThrough('all', '2026-11-28').every(({ date }) => date <= '2026-11-28')).toBe(true)
})
