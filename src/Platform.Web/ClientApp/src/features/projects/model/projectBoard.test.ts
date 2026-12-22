import { describe, expect, it } from 'vitest'
import { boardDrill, financials, rateText, type ProjectMetrics } from './projectBoard'
import { emptyFilters, projectQuery } from './projectFilters'

const metrics: ProjectMetrics = {
  count: 6, customerCount: 3, opportunityAmount: 40000, open: 2, openAmount: 5000, won: 2, lost: 1, invalid: 1, winRate: 66.67,
  quotedCount: 5, pending: 1, approvedCount: 4, approvedAmount: 26000, quotePairedCount: 3, quotePairedAmount: 16000,
  quoteCostAmount: 14000, quoteProfit: 2000, quoteMargin: 12.5, contractCount: 2, contractAmount: 12000,
  pairedCount: 1, pairedAmount: 2000, costAmount: 2600, grossProfit: -600, grossMargin: -30, negativeProfitCount: 1,
  highRisk: 1, highRiskAmount: 3000, overdue: 1, overdueAmount: 2000, unfollowed: 1,
}

describe('项目看板', () => {
  it('切换合同与报价口径时，同步切换可计算金额、覆盖量、成本与毛利，保留负值', () => {
    expect(financials(metrics, 'contracts')).toEqual({ eligible: 2, paired: 1, amount: 2000, cost: 2600, profit: -600, margin: -30 })
    expect(financials(metrics, 'quotes')).toEqual({ eligible: 4, paired: 3, amount: 16000, cost: 14000, profit: 2000, margin: 12.5 })
    expect(rateText(metrics.grossMargin)).toBe('-30.00%')
  })
  it('没有配对成本时不显示虚假零值，真实零毛利显示 0.00%', () => {
    expect(financials({ ...metrics, pairedCount: 0 }, 'contracts')).toMatchObject({ cost: null, profit: null, margin: null, amount: null })
    expect(rateText(null)).toBe('—')
    expect(rateText(financials({ ...metrics, grossMargin: 0, grossProfit: 0 }, 'contracts').margin)).toBe('0.00%')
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
  it('预签月份钻取取交集，不替换其他时间条件', () => {
    const filters = { ...emptyFilters, from: '2028-02-20', to: '2028-03-19' }
    expect(boardDrill(filters, 'months', '2028-02')).toEqual({ ...filters, to: '2028-02-29' })
    expect(boardDrill(filters, 'months', '2028-03')).toEqual({ ...filters, from: '2028-03-01' })
    expect(boardDrill({ ...filters, dateField: 'createdAt' }, 'months', '2028-02')).toBeNull()
  })
})
