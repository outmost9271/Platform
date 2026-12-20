import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import type { BoardPerson, PlanState } from '../model/board'
import { periodFor } from '../model/plans'
import { BoardResults, type RangeSelection } from './BoardResults'
import { BoardTeam } from './BoardTeam'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })
const render = (children: ReactNode) => renderToStaticMarkup(
  <I18nextProvider i18n={i18n}><LanguageProvider><MantineProvider><MemoryRouter>
    {children}
  </MemoryRouter></MantineProvider></LanguageProvider></I18nextProvider>
)
const today = '2026-12-18'
const periods = {
  year: periodFor('year', today), quarter: periodFor('quarter', today),
  month: periodFor('month', today), week: periodFor('week', today),
}
const filled = { status: 'filled', metrics: {
  opportunities: { count: 3, goal: 5, amount: 80000, amountGoal: 100000 },
  performance: { amount: 30000, amountGoal: 50000 },
  projects: { count: 1, goal: 2 }, breakthroughs: { count: 2, goal: 5 },
} } satisfies PlanState
const weekly = { status: 'filled', metrics: { ...filled.metrics,
  opportunities: { count: 3, goal: 5, amount: 80000, amountGoal: 0 },
} } satisfies PlanState
const person: BoardPerson = { userId: 'me', name: '本人姓名', year: filled, quarter: filled, month: filled, week: weekly }
const group = { id: 'g', name: '一组' }
const peer: BoardPerson = { ...person, userId: 'peer', name: '同事姓名', week: { status: 'pending', metrics: null } }
const data = { groups: [group], groupId: group.id, canUseChannels: true, periods, personal: person, members: [person, peer] }
const display: RangeSelection = { range: 'weekMonth', changeRange: () => {} }
const props = { periods, person, today, display, open: () => {} }
const memberProps = { data, today, changeGroup: () => {}, changeKind: () => {}, openTotal: () => {}, openMember: () => {} }
const progress = (html: string, label: string) => html.match(/<[^>]*role="progressbar"[^>]*>/g)
  ?.find((bar) => bar.includes(`aria-label="${label}"`))

describe('统一看板展示契约', () => {
  it('我的目标先于本周工作，每期展示两项金额和一个时间进度，周商机无金额目标', () => {
    const html = render(<BoardResults {...props} personal />)
    expect(html).toContain('我的目标')
    expect(html.indexOf('我的目标')).toBeLessThan(html.indexOf('我的本周工作'))
    expect(html.indexOf('周度目标')).toBeLessThan(html.indexOf('月度目标'))
    expect(html).toContain('季度与年度')
    expect(html).not.toMatch(/年度目标|季度目标|展开季度|查看全组|计划填报|<table|目标 0 万|目标为零/)
    expect(html.match(/时间进度 /g)).toHaveLength(2)
    expect(html).toContain('时间进度 71.43%')
    expect(html).toContain('目标统计说明')
    for (const label of ['本周商机', '周度目标业绩', '月度目标商机', '月度目标业绩']) expect(html).toContain(`查看${label}金额明细`)
    expect(html).toContain('已完成 8 万，占月商机目标 80%')
    expect(progress(html, '本周商机金额 · 占月商机目标')).toContain('aria-valuenow="80"')
    expect(html).toContain('已完成 8 万，目标 10 万，达成率 80%')
    expect(html).toContain('已完成 3 万，目标 5 万，达成率 60%')
    expect(html.match(/>还差 2 万</g)).toHaveLength(3)
    expect(html.match(/role="progressbar"/g)).toHaveLength(5)
    expect(progress(html, '本周任务进度')).toContain('aria-valuenow="42.86"')
    expect(html).toContain('已完成 3 / 7 项')
    for (const label of ['还差 2 个', '待跟进 1 个', '待突破 3 项', '达成率 60%']) expect(html).toContain(`>${label}<`)
    for (const label of ['商机数量', '项目推进', '关键人突破', '任务执行率']) expect(html).toContain(`查看${label}明细`)
    expect(html).not.toMatch(/渠道工作|其他工作|无渠道权限/)
    expect(html).toContain('42.86%')
    expect(html).not.toContain('href=')
  })

  it('超额不截断百分比，零完成与零目标不同，金额和差额保留到分', () => {
    const week: PlanState = { status: 'filled', metrics: { ...weekly.metrics,
      opportunities: { ...weekly.metrics.opportunities, amount: 159740 },
      performance: { amount: 0, amountGoal: 12000.01 },
    } }
    const month: PlanState = { status: 'filled', metrics: { ...filled.metrics,
      opportunities: { ...filled.metrics.opportunities, amount: 159740 }, performance: { amount: 100, amountGoal: 100 },
    } }
    const html = render(<BoardResults {...props} personal person={{ ...person, week, month }} />)
    expect(html).toContain('已完成 15.974 万，占月商机目标 159.74%')
    expect(html).toContain('已完成 15.974 万，目标 10 万，达成率 159.74%')
    expect(html.match(/超出 5.974 万/g)).toHaveLength(1)
    expect(progress(html, '本周商机金额 · 占月商机目标')).toContain('aria-valuenow="100"')
    expect(progress(html, '月度目标商机金额 · 达成率')).toContain('aria-valuenow="100"')
    expect(html).toContain('已完成 0 万，目标 12,000.01 元，达成率 0%')
    expect(html).toContain('还差 12,000.01 元')
    expect(progress(html, '周度目标业绩金额 · 达成率')).toContain('aria-valuenow="0"')
    expect(html).toContain('已达标')
  })

  it('归属月商机目标为零或缺失时不借用周业绩目标，周实际与数量达成率仍可见', () => {
    const month: PlanState = { status: 'filled', metrics: { ...filled.metrics,
      opportunities: { ...filled.metrics.opportunities, amountGoal: 0 },
    } }
    const html = render(<BoardResults {...props} personal person={{ ...person, month }} />)
    expect(progress(html, '月度目标商机金额 · 达成率')).toBeUndefined()
    expect(html).toContain('已完成 8 万，目标 0 万，达成率 —')
    const missing = render(<BoardResults {...props} person={{ ...person, month: { status: 'missing', metrics: null } }} />)
    for (const result of [html, missing]) {
      expect(progress(result, '本周商机金额 · 占月商机目标')).toBeUndefined()
      expect(result).toContain('已完成 8 万，占月商机目标 —')
      expect(result).toContain('>达成率 60%<')
      expect(result).toContain('已完成 3 万，目标 5 万，达成率 60%')
    }
  })

  it('只有本人也能切换团队周期；无人填报时无团队明细和假零，周计划待填写时不展示空工作项', () => {
    const team = render(<BoardTeam {...memberProps} data={{ ...data, personal: peer, members: [peer] }} kind="week" />)
    expect(team).toContain('团队统计周期')
    expect(team).toContain('暂无填报')
    expect(team.replace(/<[^>]+>/g, '')).toContain('0 / 1 人')
    expect(team).not.toMatch(/查看全组|0 万/)
    const html = render(<BoardResults {...props} person={peer} personal />)
    expect(html).toContain('周计划待填写')
    expect(progress(html, '本周任务进度')).toBeUndefined()
    expect(html).not.toMatch(/查看全组周度目标|查看任务执行率明细|项目推进|商机数量/)
  })

  it('季年原位替换周月；本人可新建缺失周期，成员只读且周任务不随目标周期切换', () => {
    const partial: BoardPerson = { ...person, year: { status: 'missing', metrics: null }, month: { status: 'pending', metrics: null } }
    const shared = { ...props, person: partial }
    const long = { ...display, range: 'quarterYear' } as const
    const personal = render(<BoardResults {...shared} display={long} personal />)
    expect(personal).toContain('create=year&amp;date=2026-01-01')
    expect(personal).not.toMatch(/人已填报|查看全组|月度目标|周度目标/)
    expect(render(<BoardResults {...shared} personal />)).toContain('kind=month&amp;date=2026-12-01')
    const html = render(<BoardResults {...shared} display={long} />)
    expect(html).toContain('查看季度目标商机金额明细')
    expect(html).toContain('查看季度目标业绩金额明细')
    expect(html).toContain('未创建')
    expect(render(<BoardResults {...shared} />)).toContain('待填写')
    expect(html).toContain('查看关键人突破明细')
    expect(progress(html, '本周任务进度')).toContain('aria-valuenow="42.86"')
    expect(html).not.toMatch(/受限|href=|新建计划|我的本周工作/)
  })

  it('本人和成员表均区分没有计划项与已有计划但完成零项', () => {
    for (const goal of [0, 2]) {
      const week: PlanState = { status: 'filled', metrics: { ...weekly.metrics, projects: { count: 0, goal },
        breakthroughs: { count: 0, goal: 0 } } }
      const mine = render(<BoardResults {...props} person={{ ...person, week }} personal />)
      const team = render(<BoardTeam {...memberProps} kind="year" data={{ ...data, members: [person, { ...peer, week }] }} />)
      for (const bar of [progress(mine, '本周任务进度'), progress(team, '同事姓名 · 本周任务进度')]) {
        if (goal) expect(bar).toContain('aria-valuenow="0"')
        else expect(bar).toBeUndefined()
      }
    }
  })

  it('团队汇总、填报人数和组员表共享一个周期与明细范围，周任务仍独立', () => {
    const html = render(<BoardTeam {...memberProps} kind="month" />)
    expect(html).toContain('团队概览')
    expect(html).not.toMatch(/本人姓名|全组合计|查看全组周度/)
    expect(html).toContain('待填写')
    expect(html.replace(/<[^>]+>/g, '')).toContain('2 / 2 人')
    expect(html).toContain('已完成 16 万，目标 20 万，达成率 80%')
    expect(html).toContain('已完成 6 万，目标 10 万，达成率 60%')
    expect(html).toContain('查看全组月度目标商机金额明细')
    expect(html).toContain('查看全组月度目标业绩金额明细')
    expect(html).toContain('同事姓名')
    expect(progress(html, '同事姓名 · 本周任务进度')).toBeUndefined()
    expect(html).toContain('含本人')
    expect(html).toContain('aria-sort="descending"')
    expect(html.match(/<td\b/g)).toHaveLength(8)
    for (const label of ['商机目标', '商机完成', '业绩目标', '业绩完成', '80%', '60%']) expect(html).toContain(label)
    const week = render(<BoardTeam {...memberProps} kind="week" />)
    expect(week).toContain('待填写')
    expect(week).not.toMatch(/查看全组月度|已完成 16 万/)
    expect(week).toContain('查看全组本周商机金额明细')
    expect(week).toContain('已完成 8 万，占月商机目标 80% · 数量达成率 60%')
    expect(week).toContain('查看全组任务执行率明细')
    expect(progress(week, '全组本周任务进度')).toContain('aria-valuenow="42.86"')
    expect(week).not.toMatch(/目标 0 万|目标为零|>商机目标</)
    expect(week.replace(/<[^>]+>/g, '')).toContain('1 / 2 人')
    expect(week.slice(week.indexOf('<table'))).not.toContain('80%')
  })
})
