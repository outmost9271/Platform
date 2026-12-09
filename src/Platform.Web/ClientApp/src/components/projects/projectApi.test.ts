import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeQuoteLineAmount, computeQuoteTotal, getBusinessToday, toBusinessDate } from './projectApi'

describe('项目报价金额', () => {
  it('按十进制逐行计算，半分进位后再汇总', () => {
    expect(computeQuoteLineAmount(0.125, 80.6)).toBe(10.08)
    expect(computeQuoteLineAmount(0.005, 1)).toBe(0.01)
    const line = { name: '实施', specification: '', quantity: 0.005, unit: '项', unitPrice: 1 }
    expect(computeQuoteTotal([line, line])).toBe(0.02)
  })

  it('大额报价的半分舍入与服务端一致', () => {
    expect(computeQuoteLineAmount(10000.5, 1000000.01)).toBe(10000500100.01)
  })
})

describe('项目业务日期', () => {
  afterEach(() => vi.useRealTimers())

  it('由东八区自然日确定创建和完结的日期边界', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-10T16:00:00Z'))
    expect(getBusinessToday()).toBe('2026-12-11')
    expect(toBusinessDate('2026-12-10T15:59:59Z')).toBe('2026-12-10')
    expect(toBusinessDate('2026-12-10T16:00:00Z')).toBe('2026-12-11')
  })
})
