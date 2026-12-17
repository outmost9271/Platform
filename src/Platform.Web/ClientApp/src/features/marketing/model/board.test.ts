import { describe, expect, it } from 'vitest'
import { boardQuery, detailQuery } from '../api/marketingPlansApi'
import { amountOf, execution, percent, summarize, type BoardScope, type Member, type Metrics } from './board'
import { periodFor } from './plans'

const metrics: Metrics = {
  opportunities: { count: 6, goal: 4, amount: 0.1, amountGoal: 1 },
  projects: { count: 1, goal: 2 },
  channels: { count: 1, goal: 3 }, tasks: { count: 1, goal: 1 },
}
const first: Member = { userId: 'a', name: '甲', status: 'filled', metrics }
const blank: Member[] = [
  { userId: 'c', name: '丙', status: 'missing', metrics: null },
  { userId: 'd', name: '丁', status: 'pending', metrics: null },
]

describe('市场计划看板', () => {
  it('执行率只合并跟进与待办，超额商机不抵消未执行任务，无渠道权限时排除渠道', () => {
    expect(percent(metrics.opportunities)).toBe(150)
    expect(execution(metrics)).toEqual({ count: 3, goal: 6 })
    expect(execution({ ...metrics, channels: null })).toEqual({ count: 2, goal: 3 })
    expect(percent({ count: 2, goal: 3 })).toBe(66.7)
    expect(percent({ count: 0, goal: 5 })).toBe(0)
    expect(percent({ count: 5, goal: 0 })).toBeNull()
    expect(percent({ count: 99999, goal: 100000 })).toBeLessThan(100)
  })

  it('成员汇总先求和再算比例，金额按分相加，未建和待填写不冒充零目标', () => {
    const second: Member = { userId: 'b', name: '乙', status: 'filled', metrics: {
      opportunities: { count: 0, goal: 1, amount: 0.2, amountGoal: 0.3 },
      projects: { count: 0, goal: 0 },
      channels: { count: 0, goal: 0 }, tasks: { count: 2, goal: 2 },
    } }
    const result = summarize([first, second, ...blank], true)
    expect(result.statuses).toEqual({ filled: 2, pending: 1, missing: 1 })
    expect(percent(execution(result.totals!))).toBe(62.5)
    expect(result.totals?.projects).toEqual({ count: 1, goal: 2 })
    expect(amountOf(result.totals!.opportunities)).toEqual({ count: 0.3, goal: 1.3 })
    expect(summarize(blank, true).totals).toBeNull()
    expect(summarize([first], false).totals?.channels).toBeNull()
  })

  it.each([
    { kind: 'year', start: '2030-01-01' }, { kind: 'quarter', start: '2030-10-01' }, { kind: 'month', start: '2030-11-01' },
  ] as const)('$kind 看板和商机金额明细按同一周期首日查询', ({ kind, start }) => {
    const period = periodFor(kind, '2030-11-15')
    const query = `kind=${kind}&date=${start}&scope=team`
    const scope: BoardScope = { groups: [{ id: 'g', name: '一组' }], people: [] }
    expect(boardQuery(period, 'team', scope, 'g', [])).toBe(`/api/marketing-plans/board?${query}&groupId=g`)
    expect(detailQuery(period, { scope: 'team', groupId: 'g', memberId: 'a' }, 'opportunities'))
      .toBe(`/api/marketing-plans/board/details?${query}&dimension=opportunities&groupId=g&memberId=a`)
  })

  it('周计划明细查询区分本人、全组和组内指定成员，数量与金额指向同一类记录', () => {
    const period = periodFor('week', '2030-03-01')
    const base = '/api/marketing-plans/board/details?kind=week&date=2030-02-25&scope='
    expect(detailQuery(period, { scope: 'personal' }, 'opportunities')).toBe(`${base}personal&dimension=opportunities`)
    expect(detailQuery(period, { scope: 'team', groupId: 'g' }, 'opportunities')).toBe(`${base}team&dimension=opportunities&groupId=g`)
    expect(detailQuery(period, { scope: 'team', groupId: 'g', memberId: 'a' }, 'projects')).toBe(`${base}team&dimension=projects&groupId=g&memberId=a`)
  })

  it('切换周期按周期首日查询，越权、空选择或已撤销的范围不会降级查询其他成员', () => {
    const week = periodFor('week', '2030-03-01')
    const scope: BoardScope = { groups: [{ id: 'group', name: '一组' }], people: [
      { id: 'a', name: '甲', groupName: '一组' }, { id: 'b', name: '乙', groupName: '一组' },
    ] }
    expect(boardQuery(week, 'personal', scope, 'group', ['b'])).toBe('/api/marketing-plans/board?kind=week&date=2030-02-25&scope=personal')
    expect(boardQuery(week, 'team', scope, 'group', [])).toContain('scope=team&groupId=group')
    expect(boardQuery(week, 'team', scope, 'other', [])).toBeNull()
    expect(boardQuery(week, 'custom', scope, '', [])).toBeNull()
    expect(boardQuery(week, 'custom', scope, '', ['a', 'x'])).toBeNull()
    expect(boardQuery(week, 'custom', scope, '', ['b', 'a', 'a'])).toContain('scope=custom&ids=a%2Cb')
  })
})
