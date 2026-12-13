import axios from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeQuoteLineAmount, computeQuoteTotal, createConflictReload, getBusinessToday, toBusinessDate } from './projectApi'

describe('冲突后的显式重载', () => {
  afterEach(() => vi.restoreAllMocks())

  it('重载返回前若已有更新版本，不再发布迟来的结果', async () => {
    const publish = vi.fn()
    const latest = { version: 5, steps: [] }
    vi.spyOn(axios, 'get').mockResolvedValue({ data: latest })
    let current = 4
    const reload = createConflictReload('/approval-settings', { version: 4, steps: [] }, publish, (v) => v >= current)
    const pending = reload(4)
    current = 6
    expect(await pending).toBeUndefined()
    expect(publish).not.toHaveBeenCalled()
  })

  it('网络失败、旧版及无效配置均不替换编辑基线，只接纳新的有效响应', async () => {
    const read = vi.spyOn(axios, 'get')
    const publish = vi.fn().mockResolvedValue(undefined)
    const reload = createConflictReload('/approval-settings', { version: 4, steps: [] }, publish)
    read.mockRejectedValueOnce(new Error('offline'))
    expect(await reload(4)).toBeUndefined()
    for (const data of [{ version: 3, steps: [] }, { version: 4, steps: [] }, { version: 5 }]) {
      read.mockResolvedValueOnce({ data })
      expect(await reload(4)).toBeUndefined()
    }
    expect(publish).not.toHaveBeenCalled()
    const latest = { version: 5, steps: [{ label: '初审', userId: 'one' }, { label: '复核', userId: 'two' }] }
    read.mockResolvedValueOnce({ data: latest })
    expect(await reload(4)).toEqual(latest)
    expect(publish).toHaveBeenCalledExactlyOnceWith(latest, { revalidate: false })
  })
})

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
