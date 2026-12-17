import { afterEach, describe, expect, it, vi } from 'vitest'
import { getBusinessToday, toBusinessDate } from './businessDate'

describe('业务日期', () => {
  afterEach(() => vi.useRealTimers())

  it('由东八区自然日确定创建和完结的日期边界', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-10T16:00:00Z'))
    expect(getBusinessToday()).toBe('2026-12-11')
    expect(toBusinessDate('2026-12-10T15:59:59Z')).toBe('2026-12-10')
    expect(toBusinessDate('2026-12-10T16:00:00Z')).toBe('2026-12-11')
  })
})
