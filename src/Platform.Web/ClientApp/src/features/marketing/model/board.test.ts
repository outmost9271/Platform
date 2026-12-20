import { describe, expect, it } from 'vitest'
import { boardQuery, detailQuery } from '../api/marketingPlansApi'
import {
  amountOf, elapsedPercent, execution, groupSummary, percent, summarize,
  type BoardOverview, type BoardPerson, type Metrics, type PlanState,
} from './board'
import { periodFor } from './plans'

const metrics: Metrics = {
  opportunities: { count: 6, goal: 4, amount: 60, amountGoal: 0.1 },
  performance: { amount: 0.1, amountGoal: 1 },
  projects: { count: 1, goal: 2 },
  channels: { count: 1, goal: 3 }, tasks: { count: 1, goal: 1 },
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
  it('执行率只合并跟进与待办，超额商机不抵消未执行任务，无渠道权限时排除渠道', () => {
    expect(percent(metrics.opportunities)).toBe(150)
    expect(execution(metrics)).toEqual({ count: 3, goal: 6 })
    expect(execution({ ...metrics, channels: null })).toEqual({ count: 2, goal: 3 })
    expect(percent({ count: 2, goal: 3 })).toBe(66.7)
    expect(percent({ count: 0, goal: 5 })).toBe(0)
    expect(percent({ count: 5, goal: 0 })).toBeNull()
    expect(percent({ count: 99999, goal: 100000 })).toBeLessThan(100)
  })

  it('成员汇总先求和再算比例，目标按分相加，未建和待填写不冒充零目标', () => {
    const second: PlanState = { status: 'filled', metrics: {
      opportunities: { count: 0, goal: 1, amount: 0, amountGoal: 0.2 },
      performance: { amount: 0.2, amountGoal: 5 },
      projects: { count: 0, goal: 0 },
      channels: { count: 0, goal: 0 }, tasks: { count: 2, goal: 2 },
    } }
    const totals = summarize([first, second, missing, pending], true)!
    expect(totals.filled).toBe(2)
    expect(percent(execution(totals))).toBe(62.5)
    expect(totals.projects).toEqual({ count: 1, goal: 2 })
    expect(amountOf(totals.opportunities)).toEqual({ count: 60, goal: 0.3 })
    expect(amountOf(totals.performance)).toEqual({ count: 0.3, goal: 6 })
    expect(percent(amountOf(totals.performance), 2)).toBe(5)
    expect(summarize([missing, pending], true)).toBeNull()
    expect(summarize([first], false)?.channels).toBeNull()
  })

  it('本人只在上方显示，但所属组的所有周期都计入本人，不平均百分比', () => {
    const members = [person('a', 10, 20), me, person('b', 5, 5)]
    const data = { ...overview, members }
    const { others, total, includesSelf } = groupSummary(data)
    expect(includesSelf).toBe(true)
    expect(others.map((p) => p.userId)).toEqual(['b', 'a'])
    expect(members.map((p) => p.userId)).toEqual(['a', 'me', 'b'])
    expect(groupSummary(data, 'year').total).toBeNull()
    const weekly = groupSummary(data, 'week').total!
    expect(weekly.filled).toBe(1)
    expect(total?.filled).toBe(3)
    expect(amountOf(groupSummary(data, 'quarter').total!.opportunities)).toEqual({ count: 180, goal: 0.3 })
    expect(percent(amountOf(total!.opportunities))).toBe(76)
    expect(execution(weekly)).toEqual({ count: 3, goal: 6 })
  })

  it('切换到本人不隶属的组不额外加本人；月度原始比例降序，零达成率排在无目标之前', () => {
    const members = [person('无目标', 1, 0), person('零', 0, 1), person('甲', 5000, 10000),
      person('乙', 5000, 9999.99), { ...person('未创建', 0, 1), month: missing }]
    const { others, total, includesSelf } = groupSummary({ ...overview, members })
    expect(includesSelf).toBe(false)
    expect(others.map((p) => p.userId)).toEqual(['乙', '甲', '零', '无目标', '未创建'])
    expect(groupSummary({ ...overview, members }, 'week').total).toBeNull()
    expect(total?.filled).toBe(4)
    expect(amountOf(total!.opportunities)).toEqual({ count: 10001, goal: 20000.99 })
    expect(groupSummary(overview).others).toEqual([])
  })

  it('组员排序跟随所选周期，未填报排在有目标的成员之后', () => {
    const monthly = person('月度第一', 20, 10)
    const other = { ...me, userId: '已填周计划' }
    const data = { ...overview, members: [monthly, other] }
    expect(groupSummary(data, 'month').others[0]).toBe(monthly)
    expect(groupSummary(data, 'week').others[0]).toBe(other)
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

  it('看板只传周一起点与可选组，商机及业绩明细按各自周期首日查询', () => {
    const week = periodFor('week', '2027-01-01')
    expect(boardQuery(week)).toBe('/api/marketing-plans/board/overview?date=2026-12-28')
    expect(boardQuery(week, 'g')).toBe('/api/marketing-plans/board/overview?date=2026-12-28&groupId=g')
    for (const period of Object.values(overview.periods)) {
      for (const dimension of ['opportunities', 'performance'] as const) {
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
  })
})
