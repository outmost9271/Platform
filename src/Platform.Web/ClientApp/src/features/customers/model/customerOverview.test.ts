import { describe, expect, it } from 'vitest'
import { customRange } from './customerDrill'
import {
  customerParams, daysBetween, metricParams, overviewScope, overviewUrl, rate, recentRange, winRate,
  type OverviewProjects,
} from './customerOverview'

const id = 'ABCDEF12-3456-4789-ABCD-1234567890AB'
const today = '2028-05-08'
const scope = (query = '', date = today) => overviewScope(new URLSearchParams(query), date)

describe('客户概览时间口径', () => {
  it('默认、未知和残缺的自定义区间都不带时间条件，不把上次明细参数带到另一客户', () => {
    for (const query of ['', 'period=invalid', 'period=custom&rangeStart=2028-01-01', 'drill=1&from=2028-01-01&to=2028-01-05']) {
      const current = scope(query)
      expect(current).toEqual({ period: 'all' })
      expect(overviewUrl(id, current.range)).toBe(`/api/customers/${id.toLowerCase()}/overview`)
    }
  })

  it.each([
    ['year', '2028-05-08', '2028-01-01'], ['quarter', '2028-05-08', '2028-04-01'],
    ['quarter', '2028-10-01', '2028-10-01'], ['quarter', '2028-01-01', '2028-01-01'],
    ['month', '2028-02-29', '2028-02-01'],
  ])('%s 使用业务日期 %s 截至当天', (period, date, from) => {
    const selected = scope(`period=${period}`, date)
    expect(selected.range).toEqual({ from, to: date })
    expect(overviewUrl(id, selected.range)).toContain(`?from=${from}&to=${date}`)
  })

  it('自定义范围允许同日和闰日，拒绝缺失、逆序、无效日期', () => {
    expect(customRange('2028-02-29', '2028-02-29')).toEqual({ from: '2028-02-29', to: '2028-02-29' })
    for (const from of ['2027-02-29', '2028-05-09', null, '0001-01-01', 'n/a']) expect(customRange(from, today)).toBeUndefined()
    expect(customRange(today, '9999-12-31')).toBeUndefined()
  })

  it('近 30 天和本月均与所选期间取交集，日期计算不受本地时区影响', () => {
    expect(recentRange('2028-03-01', '30days')).toEqual({ from: '2028-02-01', to: '2028-03-01' })
    expect(daysBetween('2028-02-29', '2028-03-01')).toBe(1)
    expect(recentRange(today, 'month', { from: '2028-04-30', to: '2028-05-03' })).toEqual({ from: '2028-05-01', to: '2028-05-03' })
    expect(recentRange(today, '30days', { from: '2020-01-01', to: '2020-02-01' })).toBeUndefined()
  })

  it('从局部指标下钻只缩小明细范围，回到自定义概览仍保持原日期，手动切换标签清除分类和页码', () => {
    const selected = scope('period=custom&rangeStart=2028-01-02&rangeEnd=2028-05-04')
    const range = recentRange(today, 'month', selected.range)
    const drill = metricParams(id, selected, { tab: 'follow-ups', range })
    expect(Object.fromEntries(drill)).toMatchObject({ customer: id, tab: 'follow-ups', drill: '1', from: '2028-05-01', to: '2028-05-04' })
    expect(overviewScope(drill, today)).toEqual(selected)
    const ticket = metricParams(id, selected, { tab: 'tickets', filters: { priority: 'P1', status: 'active' } })
    expect(Object.fromEntries(ticket)).toMatchObject({ from: '2028-01-02', priority: 'P1', status: 'active' })
    expect([...customerParams(id, overviewScope(ticket, today), 'contacts').keys()]).toEqual(['customer', 'tab', 'period', 'rangeStart', 'rangeEnd'])
  })
})

it('赢单率只比较赢单与输单，零分母不伪造百分比', () => {
  const project: OverviewProjects = { total: 10, amount: 0, overdue: 0, stages: [], results: [
    { result: 'open', count: 6, amount: 0 }, { result: 'invalid', count: 1, amount: 0 },
    { result: 'lost', count: 2, amount: 0 }, { result: 'won', count: 1, amount: 0 },
  ] }
  expect(winRate(project)).toBe('33.3%')
  expect(winRate({ ...project, results: project.results.slice(0, 2) })).toBe('—')
  expect(rate(0, 1)).toBe('0%')
  expect(rate(0, 0)).toBe('—')
})
