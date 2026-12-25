import { describe, expect, it } from 'vitest'
import { laneQuery, leadingSigningMonths, selectSigningMonth } from './projectBoard'
import { emptyFilters, projectQuery } from './projectFilters'

describe('分组看板', () => {
  it('汇总复用列表筛选和关键词，不带页码', () => {
    const filters = { ...emptyFilters, ownerId: ['a', 'b'], result: ['open'], stage: ['1', '4'], minAmount: '100' }
    const query = new URLSearchParams(projectQuery(null, '客户', filters))
    expect(query.has('page')).toBe(false)
    expect(query.getAll('ownerId')).toEqual(['a', 'b'])
    expect(query.getAll('stage')).toEqual(['1', '4'])
    expect(query.get('result')).toBe('open')
    expect(query.get('minAmount')).toBe('100')
    expect(query.get('search')).toBe('客户')
  })
  it('按状态独立翻页，保留共同筛选且不读取排除的状态', () => {
    const filters = { ...emptyFilters, projectStatus: ['sprint', 'highRisk'], stage: ['1', '4'], result: ['open'], mine: true }
    expect(laneQuery('committed', 1, '园区', filters)).toBeNull()
    expect(laneQuery('sprint', 3, '园区', filters)).toBe(projectQuery(3, '园区', { ...filters, projectStatus: ['sprint'] }))
    expect(laneQuery('highRisk', 1, '园区', filters)).toBe(projectQuery(1, '园区', { ...filters, projectStatus: ['highRisk'] }))
    expect(laneQuery('committed', 2, '', emptyFilters)).toBe('page=2&projectStatus=committed')
    expect(filters.projectStatus).toEqual(['sprint', 'highRisk'])
  })
  it('预签月份按未舍入的商机金额取前四，同额先列较早月份，不改变原顺序', () => {
    const months = [1, 10001, 20000, 20000, 10002].map((opportunityAmount, index) => ({
      key: `2027-0${index + 1}`, metrics: { count: 1, opportunityAmount },
    }))
    expect(leadingSigningMonths(months).map(m => m.key)).toEqual(['2027-03', '2027-04', '2027-05', '2027-02'])
    expect(months[0].key).toBe('2027-01')
    expect(leadingSigningMonths([])).toEqual([])
  })
  it('选择预签月份只取交集，不替换其他时间条件', () => {
    const filters = { ...emptyFilters, from: '2028-02-20', to: '2028-03-19', result: ['open'] }
    expect(selectSigningMonth(filters, '2028-02')).toEqual({ ...filters, to: '2028-02-29' })
    expect(selectSigningMonth(filters, '2028-03')).toEqual({ ...filters, from: '2028-03-01' })
    expect(selectSigningMonth(filters, '2028-04')).toBeNull()
    expect(selectSigningMonth({ ...filters, dateField: 'createdAt' }, '2028-02')).toBeNull()
  })
})
