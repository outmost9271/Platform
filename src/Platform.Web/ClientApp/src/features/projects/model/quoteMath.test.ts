import { describe, expect, it } from 'vitest'
import { computeGrossProfit, computeQuoteLineAmount, computeQuoteTotal } from './quoteMath'

describe('项目报价金额', () => {
  it('按十进制逐行计算，半分进位后再汇总', () => {
    expect(computeQuoteLineAmount(0.125, 80.6)).toBe(10.08)
    expect(computeQuoteLineAmount(0.005, 1)).toBe(0.01)
    const line = { name: '实施', specification: '', quantity: 0.005, unit: '项', unitPrice: 1 }
    expect(computeQuoteTotal([line, line])).toBe(0.02)
  })

  it('按已保存的报价减成本计算毛利，以报价为分母，保留零成本和零毛利', () => {
    expect(computeGrossProfit(120.5, 50)).toEqual({ amount: 70.5, margin: '58.51%' })
    expect(computeGrossProfit(0.3, 0.2)).toEqual({ amount: 0.1, margin: '33.33%' })
    expect(computeGrossProfit(20, 0)).toEqual({ amount: 20, margin: '100.00%' })
    expect(computeGrossProfit(20, 20)).toEqual({ amount: 0, margin: '0.00%' })
    expect(computeGrossProfit(0, 10)).toBeNull()
  })

  it('毛利率正负均按百分比四舍五入到两位，亏损金额不截断', () => {
    expect(computeGrossProfit(200, 199.99)).toEqual({ amount: 0.01, margin: '0.01%' })
    expect(computeGrossProfit(200, 200.01)).toEqual({ amount: -0.01, margin: '-0.01%' })
    expect(computeGrossProfit(60, 150)).toEqual({ amount: -90, margin: '-150.00%' })
  })

  it('大额报价的半分舍入与服务端一致', () => {
    expect(computeQuoteLineAmount(10000.5, 1000000.01)).toBe(10000500100.01)
  })
})
