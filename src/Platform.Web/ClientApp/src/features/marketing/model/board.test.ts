import { describe, expect, it } from 'vitest'
import { boardQuery, detailQuery } from '../api/marketingPlansApi'
import {
  amountOf, elapsedPercent, execution, groupSummary, percent, summarize,
  type BoardOverview, type BoardPerson, type Metrics, type PlanState,
} from './board'
import { periodFor } from './plans'

const metrics: Metrics = {
  opportunities: { count: 6, goal: 4, amount: 60, amountGoal: 0.1 },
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
const me = { ...person('me', 80, 100), week: first }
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

  it('成员汇总先求和再算比例，目标按分相加，未建和待填写不冒充零目标', () => {
    const second: PlanState = { status: 'filled', metrics: {
      opportunities: { count: 0, goal: 1, amount: 0, amountGoal: 0.2 },
      projects: { count: 0, goal: 0 },
      breakthroughs: { count: 2, goal: 2 },
    } }
    const totals = summarize([first, second, missing, pending])!
    expect(totals.projects).toEqual({ count: 1, goal: 2 })
    expect(totals.breakthroughs).toEqual({ count: 3, goal: 5 })
    expect(percent(execution(totals), 2)).toBe(57.14)
    expect(totals.opportunities).toEqual({ count: 6, goal: 5, amount: 60, amountGoal: 0.3 })
    expect(summarize([missing, pending])).toBeNull()
  })

  it('本人只在上方显示，但所属组的所有周期都计入本人，不平均百分比', () => {
    const members = [person('a', 10, 20), me, person('b', 5, 5)]
    const { others, totals, includesSelf } = groupSummary({ ...overview, members })
    expect(includesSelf).toBe(true)
    expect(others.map((p) => p.userId)).toEqual(['b', 'a'])
    expect(members.map((p) => p.userId)).toEqual(['a', 'me', 'b'])
    expect(totals.year).toBeNull()
    expect(amountOf(totals.quarter!.opportunities)).toEqual({ count: 180, goal: 0.3 })
    expect(percent(amountOf(totals.month!.opportunities))).toBe(76)
    expect(execution(totals.week!)).toEqual({ count: 2, goal: 5 })
    expect(groupSummary({ ...overview, members, canUseChannels: false }).totals).toEqual(totals)
  })

  it('切换到本人不隶属的组不额外加本人；月度原始比例降序，零达成率排在无目标之前', () => {
    const members = [person('无目标', 1, 0), person('零', 0, 1), person('甲', 5000, 10000),
      person('乙', 5000, 9999.99), { ...person('未创建', 0, 1), month: missing }]
    const { others, totals, includesSelf } = groupSummary({ ...overview, members })
    expect(includesSelf).toBe(false)
    expect(others.map((p) => p.userId)).toEqual(['乙', '甲', '零', '无目标', '未创建'])
    expect(totals.week).toBeNull()
    expect(amountOf(totals.month!.opportunities)).toEqual({ count: 10001, goal: 20000.99 })
    expect(groupSummary(overview).others).toEqual([])
  })

  it('时间进度按北京时间业务日期含当日，支持未来、历史、闰月和跨年周', () => {
    const week = overview.periods.week
    expect(elapsedPercent(week, '2026-12-27')).toBe(0)
    expect(elapsedPercent(week, '2026-12-28')).toBe(14.29)
    expect(elapsedPercent(week, '2027-01-01')).toBe(71.43)
    expect(elapsedPercent(week, '2027-01-03')).toBe(100)
    expect(elapsedPercent(week, '2027-01-05')).toBe(100)
    expect(elapsedPercent(periodFor('month', '2028-02-01'), '2028-02-28')).toBe(96.55)
  })

  it('看板只传周一起点与可选组，四个周期的商机明细按各自首日查询', () => {
    const week = periodFor('week', '2027-01-01')
    expect(boardQuery(week)).toBe('/api/marketing-plans/board/overview?date=2026-12-28')
    expect(boardQuery(week, 'g')).toBe('/api/marketing-plans/board/overview?date=2026-12-28&groupId=g')
    for (const period of Object.values(overview.periods)) {
      const url = `/api/marketing-plans/board/details?kind=${period.kind}&date=${period.start}&scope=team&dimension=opportunities`
      expect(detailQuery(period, { scope: 'team', groupId: 'g', memberId: 'a' }, 'opportunities')).toBe(`${url}&groupId=g&memberId=a`)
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
