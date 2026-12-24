import { describe, expect, it } from 'vitest'
import { boardDrill, financials, laneQuery, leadingSigningMonths, rateText, type ProjectMetrics } from './projectBoard'
import { emptyFilters, projectQuery } from './projectFilters'

const metrics: ProjectMetrics = {
  count: 6, customerCount: 3, opportunityAmount: 40000, open: 2, openAmount: 5000, won: 2, lost: 1, invalid: 1, winRate: 66.67,
  quotedCount: 5, pending: 1, approvedCount: 4, approvedAmount: 26000, quotePairedCount: 4, quotePairedAmount: 26000,
  quoteCostAmount: 22750, quoteProfit: 3250, quoteMargin: 12.5, contractCount: 2, contractAmount: 12000,
  pairedCount: 2, pairedAmount: 12000, costAmount: 15600, grossProfit: -3600, grossMargin: -30, negativeProfitCount: 1,
  highRisk: 1, highRiskAmount: 3000, overdue: 1, overdueAmount: 2000, unfollowed: 1,
}

describe('项目看板', () => {
  it('在赢单与全部生效报价间切换时，金额、成本与毛利按同一批报价展示，保留负值', () => {
    expect(financials(metrics, 'contracts')).toEqual({ eligible: 2, paired: 2, amount: 12000, cost: 15600, profit: -3600, margin: -30 })
    expect(financials(metrics, 'quotes')).toEqual({ eligible: 4, paired: 4, amount: 26000, cost: 22750, profit: 3250, margin: 12.5 })
    expect(rateText(metrics.grossMargin)).toBe('-30.00%')
  })
  it('没有生效报价时不显示虚假零值，保留真实零成本和零毛利', () => {
    const none = { ...metrics, contractCount: 0, contractAmount: 0, pairedCount: 0, pairedAmount: 0, costAmount: 0, grossProfit: 0, grossMargin: null }
    expect(financials(none, 'contracts')).toMatchObject({ cost: null, profit: null, margin: null, amount: null })
    expect(rateText(null)).toBe('—')
    expect(financials({ ...metrics, costAmount: 0, grossProfit: 12000, grossMargin: 100 }, 'contracts').cost).toBe(0)
    expect(rateText(financials({ ...metrics, costAmount: 12000, grossMargin: 0, grossProfit: 0 }, 'contracts').margin)).toBe('0.00%')
  })
  it('复用全量筛选且不带页码，钻取只收窄该维度，保留关键词和其他条件', () => {
    const filters = { ...emptyFilters, ownerId: ['a', 'b'], result: ['open'], stage: ['1', '4'], minAmount: '100' }
    const query = new URLSearchParams(projectQuery(null, '客户', filters))
    expect(query.has('page')).toBe(false)
    expect(query.getAll('ownerId')).toEqual(['a', 'b'])
    expect(query.get('search')).toBe('客户')
    expect(boardDrill(filters, 'owners', 'b')).toEqual({ ...filters, ownerId: ['b'] })
    expect(boardDrill(filters, 'stages', '4')).toEqual({ ...filters, stage: ['4'] })
    expect(boardDrill(filters, 'statuses', 'highRisk')).toEqual({ ...filters, projectStatus: ['highRisk'] })
    expect(boardDrill(filters, 'types', 'renewal')).toEqual({ ...filters, projectType: ['renewal'] })
    expect(boardDrill(emptyFilters, 'results', 'lost')).toEqual({ ...emptyFilters, result: ['lost'] })
  })
  it('分组看板按状态独立翻页，保留共同筛选且不读取排除的状态', () => {
    const filters = { ...emptyFilters, projectStatus: ['sprint', 'highRisk'], stage: ['1', '4'], result: ['open'], mine: true }
    expect(laneQuery('committed', 1, '园区', filters)).toBeNull()
    expect(laneQuery('sprint', 3, '园区', filters)).toBe(projectQuery(3, '园区', { ...filters, projectStatus: ['sprint'] }))
    expect(laneQuery('highRisk', 1, '园区', filters)).toBe(projectQuery(1, '园区', { ...filters, projectStatus: ['highRisk'] }))
    expect(laneQuery('committed', 2, '', emptyFilters)).toBe('page=2&projectStatus=committed')
    expect(filters.projectStatus).toEqual(['sprint', 'highRisk'])
  })
  it('预签月份按未舍入的商机金额取前四，同额先列较早月份，不改变统计看板顺序', () => {
    const months = [1, 10001, 20000, 20000, 10002].map((opportunityAmount, index) => {
      const key = `2027-0${index + 1}`
      return { key, label: key, metrics: { ...metrics, opportunityAmount } }
    })
    expect(leadingSigningMonths(months).map(m => m.key)).toEqual(['2027-03', '2027-04', '2027-05', '2027-02'])
    expect(months[0].key).toBe('2027-01')
    expect(leadingSigningMonths([])).toEqual([])
  })
  it('预签月份钻取取交集，不替换其他时间条件', () => {
    const filters = { ...emptyFilters, from: '2028-02-20', to: '2028-03-19' }
    expect(boardDrill(filters, 'months', '2028-02')).toEqual({ ...filters, to: '2028-02-29' })
    expect(boardDrill(filters, 'months', '2028-03')).toEqual({ ...filters, from: '2028-03-01' })
    expect(boardDrill({ ...filters, dateField: 'createdAt' }, 'months', '2028-02')).toBeNull()
  })
})
