import { describe, expect, it } from 'vitest'
import { boardQuery, detailQuery } from '../api/marketingPlansApi'
import {
  amountOf, boardMeasure, boardWeek, execution, groupSummary, percent, summarize,
  type BoardOverview, type BoardPerson, type Metrics, type PlanState,
} from './board'
import { periodFor } from './plans'

const metrics: Metrics = {
  opportunities: { count: 6, goal: 4, amount: 60, amountGoal: 0.1 },
  performance: { amount: 0.1, amountGoal: 1 },
  grossProfit: { amount: -12.34, amountGoal: 20 },
  projects: { count: 1, goal: 2 },
  breakthroughs: { count: 1, goal: 3 },
}
const first: PlanState = { status: 'filled', metrics }
const missing: PlanState = { status: 'missing', metrics: null }
const pending: PlanState = { status: 'pending', metrics: null }
const person = (userId: string, amount: number, amountGoal: number): BoardPerson => ({
  userId, name: userId, year: missing, quarter: first,
  month: { status: 'filled', metrics: { ...metrics, opportunities: { ...metrics.opportunities, amount, amountGoal } } },
  week: pending,
})
const week = (amount: number, amountGoal: number, target = 0): PlanState => ({ status: 'filled', metrics: {
  ...metrics, opportunities: { ...metrics.opportunities, amountGoal: target }, performance: { amount, amountGoal },
} })
const me = { ...person('me', 80, 100), week: week(20, 50) }
const overview: BoardOverview = {
  groups: [{ id: 'g', name: '一组' }], groupId: 'g', canUseChannels: true, personal: me, members: [],
  periods: {
    year: periodFor('year', '2026-12-28'), quarter: periodFor('quarter', '2026-12-28'),
    month: periodFor('month', '2026-12-28'), week: periodFor('week', '2026-12-28'),
  },
}

describe('统一市场计划看板', () => {
  it('执行率只统计项目推进和关键人突破，商机数量和金额超额不抵消未完成项', () => {
    expect(percent(metrics.opportunities)).toBe(150)
    expect(execution(metrics)).toEqual({ count: 2, goal: 5 })
    expect(percent(execution(metrics))).toBe(40)
    const empty = { count: 0, goal: 0 }
    expect(percent(execution({ ...metrics, projects: empty, breakthroughs: empty }))).toBeNull()
    expect(percent({ count: 2, goal: 3 })).toBe(66.7)
    expect(percent({ count: 0, goal: 5 })).toBe(0)
    expect(percent({ count: 5, goal: 0 })).toBeNull()
    expect(percent({ count: 99999, goal: 100000 })).toBeLessThan(100)
  })

  it('成员汇总包含已复盘的实时指标，先按分求和再算比例，未建和未制定不冒充零目标', () => {
    const second: PlanState = { status: 'filled', reviewedAt: Date.parse('2027-01-01T04:00:00Z'), metrics: {
      opportunities: { count: 0, goal: 1, amount: 0, amountGoal: 0.2 },
      performance: { amount: 0.2, amountGoal: 5 },
      grossProfit: { amount: 8.11, amountGoal: 40 },
      projects: { count: 0, goal: 0 },
      breakthroughs: { count: 2, goal: 2 },
    } }
    const totals = summarize([first, second, missing, pending])!
    expect(totals.filled).toBe(2)
    expect(totals.projects).toEqual({ count: 1, goal: 2 })
    expect(totals.breakthroughs).toEqual({ count: 3, goal: 5 })
    expect(percent(execution(totals), 2)).toBe(57.14)
    expect(totals.opportunities).toEqual({ count: 6, goal: 5, amount: 60, amountGoal: 0.3 })
    expect(amountOf(totals.performance)).toEqual({ count: 0.3, goal: 6 })
    expect(percent(amountOf(totals.performance), 2)).toBe(5)
    expect(boardMeasure(totals, 'grossProfit')).toEqual({ actual: -4.23, goal: 60, rate: -7.05 })
    expect(percent({ count: -1, goal: 32 }, 2)).toBe(-3.13)
    expect(summarize([missing, pending])).toBeNull()
  })

  it('默认统计周度，组员行不重复本人，按当前周期合计而不平均百分比', () => {
    const members = [person('a', 10, 20), me, person('b', 5, 5)]
    const data = { ...overview, members }
    const { others, total } = groupSummary(data, 'month')
    expect(others.map((p) => p.userId)).toEqual(['b', 'a'])
    expect(members.map((p) => p.userId)).toEqual(['a', 'me', 'b'])
    const annual = groupSummary(data, 'year')
    expect(annual.total).toBeNull()
    expect(groupSummary(data)).toEqual(groupSummary(data, 'week'))
    expect(groupSummary({ ...data, members: members.filter((member) => member !== me) }).total).toBeNull()
    expect(amountOf(groupSummary(data, 'quarter').total!.opportunities)).toEqual({ count: 180, goal: 0.3 })
    expect(total?.filled).toBe(3)
    expect(percent(amountOf(total!.opportunities))).toBe(76)
    const weekly = groupSummary(data, 'week').total!
    expect(weekly.filled).toBe(1)
    expect(execution(weekly)).toEqual({ count: 2, goal: 5 })
    expect(groupSummary({ ...data, canUseChannels: false }, 'week').total).toEqual(weekly)
  })

  it('切换到本人不隶属的组不额外加本人；月度原始比例降序，零达成率排在无目标之前', () => {
    const members = [person('无目标', 1, 0), person('零', 0, 1), person('甲', 5000, 10000),
      person('乙', 5000, 9999.99), { ...person('未创建', 0, 1), month: missing }]
    const { others, total } = groupSummary({ ...overview, members }, 'month')
    expect(others.map((p) => p.userId)).toEqual(['乙', '甲', '零', '无目标', '未创建'])
    expect(groupSummary({ ...overview, members }, 'week').total).toBeNull()
    expect(total?.filled).toBe(4)
    expect(amountOf(total!.opportunities)).toEqual({ count: 10001, goal: 20000.99 })
    expect(groupSummary(overview).others).toEqual([])
  })

  it('周商机独立比较金额和数量，全组汇总各自目标，不借月目标或周业绩目标', () => {
    const peer = { ...person('同事', 40, 80), week: week(12, 20, 10000) }
    const members = [me, peer, person('周计划未制定', 10, 1000)]
    const { total } = groupSummary({ ...overview, members }, 'week')
    expect(boardMeasure(me.week.metrics!, 'opportunities')).toEqual({ actual: 60, goal: 0, rate: null })
    expect(boardMeasure(peer.week.metrics!, 'opportunities')).toEqual({ actual: 60, goal: 10000, rate: 0.6 })
    expect(boardMeasure(total!, 'opportunities')).toEqual({ actual: 120, goal: 10000, rate: 1.2 })
    expect(total!.opportunities).toMatchObject({ count: 12, goal: 8 })
    expect(boardMeasure(total!, 'performance')).toEqual({ actual: 32, goal: 70, rate: 45.71 })
  })

  it('周按业绩排序，月季年按商机排序；未建、未制定和零目标均排在实际 0% 之后', () => {
    const high = { ...person('周第一', 1, 10), week: week(1, 1) }
    const low = { ...person('月第一', 10, 10), week: week(0, 1) }
    const members = [person('未制定', 1, 2), { ...person('未建', 1, 2), week: missing },
      { ...person('零目标', 1, 2), week: week(60, 0) }, low, high]
    const data = { ...overview, members }
    const weekly = groupSummary(data, 'week')
    expect(weekly.sortedBy).toBe('performance')
    expect(weekly.others.map((p) => p.name)).toEqual(['周第一', '月第一', '未制定', '未建', '零目标'])
    for (const kind of ['month', 'quarter', 'year'] as const) {
      const selected = groupSummary({ ...overview, members: members.map((p) => ({ ...p, [kind]: p.month })) }, kind)
      expect(selected.sortedBy).toBe('opportunities')
      expect(selected.others[0].name).toBe('月第一')
    }
  })

  it('周度沿用跨年周一，直接选择月季年时不落到上一期，切换维度保留原周一', () => {
    expect(boardWeek('week', '2027-01-01').start).toBe('2026-12-28')
    for (const kind of ['month', 'quarter', 'year'] as const) {
      expect(boardWeek(kind, '2027-01-01').start).toBe('2027-01-04')
      expect(boardWeek(kind, '2026-12-28').start).toBe('2026-12-28')
    }
    expect(boardWeek('month', '2026-08-01').start).toBe('2026-08-03')
  })

  it('看板只传周一起点与可选组，商机、业绩和毛利明细按各自周期首日查询', () => {
    const week = periodFor('week', '2027-01-01')
    expect(boardQuery(week)).toBe('/api/marketing-plans/board/overview?date=2026-12-28')
    expect(boardQuery(week, 'g')).toBe('/api/marketing-plans/board/overview?date=2026-12-28&groupId=g')
    for (const period of Object.values(overview.periods)) {
      for (const dimension of ['opportunities', 'performance', 'grossProfit'] as const) {
        const url = `/api/marketing-plans/board/details?kind=${period.kind}&date=${period.start}&scope=team&dimension=${dimension}`
        expect(detailQuery(period, { scope: 'team', groupId: 'g', memberId: 'a' }, dimension)).toBe(`${url}&groupId=g&memberId=a`)
      }
    }
  })

  it('周计划明细查询区分本人、全组和组内指定成员，数量与金额指向同一类记录', () => {
    const period = periodFor('week', '2030-03-01')
    const base = '/api/marketing-plans/board/details?kind=week&date=2030-02-25&scope='
    expect(detailQuery(period, { scope: 'personal' }, 'opportunities')).toBe(`${base}personal&dimension=opportunities`)
    expect(detailQuery(period, { scope: 'team', groupId: 'g' }, 'opportunities')).toBe(`${base}team&dimension=opportunities&groupId=g`)
    expect(detailQuery(period, { scope: 'team', groupId: 'g', memberId: 'a' }, 'projects')).toBe(`${base}team&dimension=projects&groupId=g&memberId=a`)
    expect(detailQuery(period, { scope: 'personal' }, 'breakthroughs')).toBe(`${base}personal&dimension=breakthroughs`)
    expect(detailQuery(period, { scope: 'team', groupId: 'g' }, 'execution')).toBe(`${base}team&dimension=execution&groupId=g`)
  })
})
