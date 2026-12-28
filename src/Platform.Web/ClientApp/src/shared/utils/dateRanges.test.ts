import { describe, expect, it } from 'vitest'
import { dateRanges, validRangeDay } from './dateRanges'

describe('时间范围快捷选择', () => {
  it('跨年按自然周期计算，周一至周日，今天取同日', () => {
    expect(dateRanges('2026-12-28')).toEqual({
      year: { from: '2026-01-01', to: '2026-12-31' },
      previousYear: { from: '2025-01-01', to: '2025-12-31' },
      nextYear: { from: '2027-01-01', to: '2027-12-31' },
      quarter: { from: '2026-10-01', to: '2026-12-31' },
      previousQuarter: { from: '2026-07-01', to: '2026-09-30' },
      nextQuarter: { from: '2027-01-01', to: '2027-03-31' },
      month: { from: '2026-12-01', to: '2026-12-31' },
      previousMonth: { from: '2026-11-01', to: '2026-11-30' },
      nextMonth: { from: '2027-01-01', to: '2027-01-31' },
      week: { from: '2026-12-28', to: '2027-01-03' },
      previousWeek: { from: '2026-12-21', to: '2026-12-27' },
      nextWeek: { from: '2027-01-04', to: '2027-01-10' },
      today: { from: '2026-12-28', to: '2026-12-28' },
    })
  })

  it('按客户口径只截断本期，上一期与下一期仍是整段', () => {
    const ranges = dateRanges('2028-03-01', true)
    expect(ranges.previousMonth).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(ranges.previousQuarter).toEqual({ from: '2027-10-01', to: '2027-12-31' })
    for (const range of [ranges.year, ranges.quarter, ranges.month, ranges.week]) expect(range.to).toBe('2028-03-01')
    expect(ranges.nextWeek).toEqual({ from: '2028-03-06', to: '2028-03-12' })
    expect(dateRanges('2027-01-03').week).toEqual(dateRanges('2026-12-28').week)
  })

  it('拒绝不完整日期、异常月日和超出调用方边界的日期', () => {
    const max = '9999-12-30'
    for (const value of ['', '2026-1-01', '2026-02-29', '2028-04-31', '0001-01-01', '9999-12-31']) {
      expect(validRangeDay(value, max)).toBe(false)
    }
    expect(validRangeDay('2028-02-29', max)).toBe(true)
    expect(validRangeDay('9999-12-31', '9999-12-31')).toBe(true)
  })
})
