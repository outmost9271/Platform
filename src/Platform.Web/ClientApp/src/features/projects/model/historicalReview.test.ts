import { describe, expect, it } from 'vitest'
import { historicalDraft, historicalEdited, historicalQueueChanged, historicalSelection, type HistoricalReviewItem } from './historicalReview'

const today = '2026-03-01'
const won: HistoricalReviewItem = {
  projectId: 'won', code: 'P1', name: '示例项目', customerName: '示例客户', version: 3,
  stage: 7, result: 'won', createdDate: '2026-02-01', completedDate: '2026-02-28',
  quoteId: 'q1', total: 120, costTotal: 100, note: '请核实含税出货价',
}
const open: HistoricalReviewItem = { ...won, projectId: 'open', stage: 5, result: 'open', quoteId: 'q2' }
const review = (item: HistoricalReviewItem) => ({ ...historicalDraft(item), selected: true })

describe('历史核价', () => {
  it('初次读取和刷新不勾选，修改不等于同意，只发送勾选行的核实值和原版本', () => {
    const draft = historicalDraft(won)
    const skipped = { ...historicalDraft(open), total: '3.456' }
    expect(historicalEdited(draft)).toBe(false)
    expect(historicalEdited(skipped)).toBe(true)
    expect(historicalSelection([draft, skipped], today).items).toBeNull()
    const selected = { ...draft, selected: true, total: '98.01', costTotal: '99.02', completedDate: today }
    const result = historicalSelection([selected, skipped], today)
    expect(result.items).toStrictEqual([
      { projectId: 'won', version: 3, quoteId: 'q1', total: 98.01, costTotal: 99.02, completedDate: today },
    ])
    expect(result.selected[0].profit?.amount).toBe(-1.01)
    expect(historicalSelection([historicalDraft(won)], today).items).toBeNull()
  })

  it('混合批次只给已完结项目传日期，输单和无效不带金额或报价', () => {
    const dates = (['lost', 'invalid'] as const).map(result => review({ ...won, result, projectId: result, quoteId: null }))
    const rows = [{ ...review(open), completedDate: today, costTotal: '0.00' }, ...dates]
    expect(historicalSelection(rows, today).items).toStrictEqual([
      { projectId: 'open', version: 3, quoteId: 'q2', total: 120, costTotal: 0, completedDate: null },
      { projectId: 'lost', version: 3, quoteId: null, total: null, costTotal: null, completedDate: '2026-02-28' },
      { projectId: 'invalid', version: 3, quoteId: null, total: null, costTotal: null, completedDate: '2026-02-28' },
    ])
  })

  it('任一勾选项金额缺失、超限或超过两位小数都阻止整批提交，不擅自舍入', () => {
    for (const field of ['total', 'costTotal']) {
      for (const value of ['', ' ', '-0.01', '1e3', '0.001', '123.450', '1000000000000.01']) {
        const bad = { ...review(won), [field]: value }
        expect(historicalSelection([review(open), bad], today).items).toBeNull()
      }
    }
    expect(historicalSelection([{ ...review(won), total: '0.00' }], today).items).toBeNull()
    const limit = '1000000000000.00'
    expect(historicalSelection([{ ...review(won), total: limit, costTotal: limit }], today).items).not.toBeNull()
    expect(historicalSelection([{ ...review(won), total: '0.01', costTotal: '0' }], today).items).not.toBeNull()
  })

  it('业务完结日期必须真实且在建档日到今天之间，不代填缺失日期', () => {
    for (const quoteId of [null, won.quoteId]) {
      for (const completedDate of [null, '', '2026-01-31', '2026-02-29', '2026-03-02', '2026-2-15']) {
        expect(historicalSelection([review({ ...won, quoteId, completedDate })], today).items).toBeNull()
      }
      for (const completedDate of [won.createdDate, today]) {
        expect(historicalSelection([review({ ...won, quoteId, completedDate })], today).items?.[0].completedDate).toBe(completedDate)
      }
    }
  })

  it('版本冲突后，刷新只返回原版本、旧版本或仅未选项目变化时不解除提交锁', () => {
    expect(historicalQueueChanged([won], [won, { ...open, version: 4 }])).toBe(false)
    expect(historicalQueueChanged([won], [{ ...won, version: 2 }])).toBe(false)
    expect(historicalQueueChanged([won, open], [won, { ...open, version: 4 }])).toBe(true)
    expect(historicalQueueChanged([won, open], [open])).toBe(true)
  })
})
