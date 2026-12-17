import { describe, expect, it } from 'vitest'
import { computeQuoteLineAmount, computeQuoteTotal } from './quoteMath'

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
