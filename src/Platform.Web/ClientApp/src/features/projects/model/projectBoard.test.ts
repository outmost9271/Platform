import { describe, expect, it } from 'vitest'
import { isProjectBoard, laneQuery, leadingSigningMonths, selectSigningMonth } from './projectBoard'
import { emptyFilters, periodRange, projectQuarters, projectQuery, quarterOf, selectedPeriod } from './projectFilters'

describe('项目看板', () => {
  it('默认打开看板，只有指定列表才显示列表', () => {
    expect(isProjectBoard(new URLSearchParams())).toBe(true)
    expect(isProjectBoard(new URLSearchParams('view=grouped'))).toBe(true)
    expect(isProjectBoard(new URLSearchParams('view=list'))).toBe(false)
  })
  it('按年度切换自然季度，覆盖闰日、季度边界和全年，非整季区间不误选', () => {
    const ranges = projectQuarters.map(q => periodRange('2028', q))
    expect(ranges).toEqual([
      { from: '2028-01-01', to: '2028-03-31' }, { from: '2028-04-01', to: '2028-06-30' },
      { from: '2028-07-01', to: '2028-09-30' }, { from: '2028-10-01', to: '2028-12-31' },
    ])
    expect(ranges.map(selectedPeriod)).toEqual(projectQuarters)
    expect(quarterOf('2028-02-29')).toBe('Q1')
    expect(quarterOf('2028-04-01')).toBe('Q2')
    expect(quarterOf('2028-12-31')).toBe('Q4')
    expect(periodRange('2028', 'year')).toEqual({ from: '2028-01-01', to: '2028-12-31' })
    expect(selectedPeriod(periodRange('2028', 'year'))).toBe('year')
    expect(selectedPeriod({ from: '2028-01-01', to: '2028-03-30' })).toBeNull()
    expect(selectedPeriod({ from: '2028-10-01', to: '2029-03-31' })).toBeNull()
    expect(selectedPeriod(emptyFilters)).toBeNull()
  })
  it('只看星标叠加搜索及其他筛选，列表、汇总与分栏共用，清空后不限制', () => {
    const filters = { ...emptyFilters, starred: true, mine: true, stage: ['4'], projectType: ['other'],
      amountUnit: 'wan' as const, minAmount: '0.000001', maxAmount: '1.234567' }
    for (const query of [projectQuery(1, '园区', filters), projectQuery(null, '园区', filters), laneQuery('sprint', 1, '园区', filters)]) {
      expect(Object.fromEntries(new URLSearchParams(query!))).toMatchObject({ starred: 'true', mine: 'true', stage: '4', search: '园区',
        projectType: 'other', minAmount: '0.01', maxAmount: '12345.67' })
    }
    expect(projectQuery(null, '', emptyFilters)).toBe('')
  })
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
    expect(laneQuery('committed', 2, '', emptyFilters)).toBe('page=2&projectStatus=committed&result=open')
    expect(filters.projectStatus).toEqual(['sprint', 'highRisk'])
  })
  it('仅冲刺栏传低风险条件，未勾选显式传 false，全部和其他查询不传', () => {
    const filters = { ...emptyFilters, starred: true, stage: ['1'], result: ['open', 'won'] }
    for (const risk of [true, false]) {
      expect(Object.fromEntries(new URLSearchParams(laneQuery('sprint', 2, '园区', filters, risk)!))).toEqual({
        page: '2', search: '园区', starred: 'true', stage: '1', projectStatus: 'sprint', result: 'open', isLowRisk: String(risk),
      })
      for (const status of ['committed', 'highRisk'] as const) {
        expect(laneQuery(status, 1, '', filters, risk)).toBe(laneQuery(status, 1, '', filters))
      }
      expect(laneQuery('sprint', 1, '', { ...filters, projectStatus: ['highRisk'] }, risk)).toBeNull()
    }
    for (const query of [laneQuery('sprint', 1, '', filters, null), projectQuery(1, '', filters), projectQuery(null, '', filters)]) {
      expect(query).not.toContain('isLowRisk')
    }
  })
  it('三栏先取进行中的交集再分页，混选结果不影响列表和汇总', () => {
    const filters = { ...emptyFilters, result: ['won', 'open', 'lost', 'invalid'], stage: ['6', '7'] }
    for (const status of ['sprint', 'highRisk', 'committed'] as const) {
      const params = new URLSearchParams(laneQuery(status, 2, '', filters)!)
      expect(params.getAll('result')).toEqual(['open'])
      expect(params.get('page')).toBe('2')
      expect(params.getAll('projectStatus')).toEqual([status])
      for (const result of ['won', 'lost', 'invalid']) {
        expect(laneQuery(status, 1, '', { ...emptyFilters, result: [result] })).toBeNull()
      }
    }
    for (const page of [null, 1]) {
      expect(new URLSearchParams(projectQuery(page, '', filters)).getAll('result')).toEqual(['invalid', 'lost', 'open', 'won'])
    }
  })
  it('仅选已完结阶段或限定完结日期时不请求分栏，项目完结草稿仍为进行中', () => {
    expect(laneQuery('sprint', 1, '', { ...emptyFilters, stage: ['7'] })).toBeNull()
    expect(laneQuery('sprint', 1, '', { ...emptyFilters, dateField: 'completedDate', from: '2026-01-01', to: '2026-12-31' })).toBeNull()
    expect(laneQuery('sprint', 1, '', { ...emptyFilters, stage: ['6'] })).toContain('stage=6&projectStatus=sprint&result=open')
  })
  it('预签月份按未舍入的商机金额取前四，同额先列较早月份，不改变原顺序', () => {
    const months = [0.01, 10001.01, 20000.02, 20000.02, 10001.02].map((opportunityAmount, index) => ({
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
