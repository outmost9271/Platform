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
import { BoardResults } from './BoardResults'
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
  opportunities: { count: 3, goal: 5, amount: 80000, amountGoal: 160000 },
} } satisfies PlanState
const person: BoardPerson = { userId: 'me', name: '本人姓名', year: filled, quarter: filled, month: filled, week: weekly }
const group = { id: 'g', name: '一组' }
const peer: BoardPerson = { ...person, userId: 'peer', name: '同事姓名', week: { status: 'pending', metrics: null } }
const data = { groups: [group], groupId: group.id, canUseChannels: true, periods, personal: person, members: [person, peer] }
const props = { periods, person, today, open: () => {} }
const memberProps = { data, changeGroup: () => {}, changeKind: () => {}, openTotal: () => {}, openMember: () => {} }
const progress = (html: string, label: string) => html.match(/<[^>]*role="progressbar"[^>]*>/g)
  ?.find((bar) => bar.includes(`aria-label="${label}"`))
const visible = (html: string) => html.replace(/<[^>]+>/g, '')

describe('统一看板展示契约', () => {
  it('周月季年同屏，金额只标一次单位，不显示时间、差额文案与商机数量达成率', () => {
    const html = render(<BoardResults {...props} personal />)
    expect(html.match(/data-period="\w+"/g)).toEqual(['week', 'month', 'quarter', 'year'].map((key) => `data-period="${key}"`))
    expect(visible(html)).not.toMatch(/完成 \/ 目标|时间进度|还差|超出|待突破|待跟进|达成率|占月|已达标/)
    expect(visible(html)).toContain('8.00 / 10.00 万元')
    expect(visible(html)).toContain('3.00 / 5.00 万元')
    expect(html.match(/金额明细"/g)).toHaveLength(8)
    expect(html).toContain('已完成 8.00 万元，目标 10.00 万元，达成率 80.00%')
    expect(progress(html, '本周任务进度')).toContain('aria-valuenow="42.86"')
    expect(html).toContain('已完成 3 / 7 项')
    expect(html).toContain('查看任务执行率明细')
    expect(visible(html)).toMatch(/商机工作3 \/ 5.*项目推进1 \/ 2.*关键人突破2 \/ 5/)
    expect(html.match(/查看(?:商机工作|项目推进|关键人突破)明细/g)).toEqual(['查看商机工作明细', '查看项目推进明细', '查看关键人突破明细'])
    expect(html).toContain('计划制定')
    expect(html).toContain('计划完成')
    expect(html).toContain('当前阶段达到或超过目标阶段，且本周有项目跟进')
    expect(html).toContain('标为「已达成」的关键人突破跟进')
  })

  it('周商机按本周金额目标显示进度，月目标为零或未建均不影响', () => {
    const withoutTarget = { ...filled, metrics: { ...filled.metrics,
      opportunities: { ...filled.metrics.opportunities, amountGoal: 0 },
    } }
    for (const month of [filled, withoutTarget, { status: 'missing', metrics: null } as const]) {
      const html = render(<BoardResults {...props} person={{ ...person, month }} />)
      expect(html).toContain('查看周度目标商机金额明细')
      expect(html).toContain('已完成 8.00 万元，目标 16.00 万元，达成率 50.00%')
      expect(visible(html)).toContain('8.00 / 16.00 万元')
      expect(progress(html, '周度目标商机金额 · 达成率')).toContain('aria-valuenow="50"')
      expect(html).not.toMatch(/只设数量目标|占月商机目标/)
      if (month === withoutTarget) {
        expect(visible(html)).toContain('8.00 / 0.00 万元—')
        expect(progress(html, '月度目标商机金额 · 达成率')).toBeUndefined()
      }
    }
  })

  it('看板金额和百分比固定两位小数，达成率按未舍入金额计算，超额不截断', () => {
    const week: PlanState = { ...weekly, metrics: { ...weekly.metrics, performance: { amount: 0, amountGoal: 12000.01 } } }
    const month: PlanState = { ...filled, metrics: { ...filled.metrics,
      opportunities: { ...filled.metrics.opportunities, amount: 159740 }, performance: { amount: 100, amountGoal: 10000 },
    } }
    const html = render(<BoardResults {...props} personal person={{ ...person, week, month }} />)
    expect(visible(html)).toContain('15.97 / 10.00 万元')
    expect(visible(html)).toContain('159.74%')
    expect(progress(html, '月度目标商机金额 · 达成率')).toContain('aria-valuenow="100"')
    expect(visible(html)).toContain('0.00 / 1.20 万元0.00%')
    expect(visible(html)).toContain('0.01 / 1.00 万元1.00%')
    expect(visible(html)).not.toMatch(/ 元|¥/)
    expect(progress(html, '周度目标业绩金额 · 达成率')).toContain('aria-valuenow="0"')
  })

  it('无人制定时无团队明细和假零，周计划未制定时不展示空工作项', () => {
    const team = render(<BoardTeam {...memberProps} data={{ ...data, personal: peer, members: [peer] }} kind="week" />)
    expect(team).toContain('团队统计周期')
    expect(team).toContain('暂无已制定的计划')
    expect(team).not.toMatch(/查看全组|0 万/)
    const html = render(<BoardResults {...props} person={peer} personal />)
    expect(html).toContain('周计划未制定')
    expect(progress(html, '本周任务进度')).toBeUndefined()
    expect(html).not.toMatch(/查看任务执行率明细|项目推进|商机数量/)
  })

  it('四周期预建后只能制定，复盘保存和周期结束均不锁定两个独立入口', () => {
    const pending = { status: 'pending', metrics: null } as const
    const draft = { ...person, year: pending, quarter: pending, month: pending, week: pending }
    const reviewed = { ...filled, reviewedAt: Date.parse('2027-01-01T04:00:00Z') }
    const saved = { ...person, year: reviewed, quarter: reviewed, month: reviewed, week: reviewed }
    const mine = (person: BoardPerson) => render(<BoardResults {...props} personal person={person} today="2027-01-02" />)
    const before = mine(draft)
    const after = mine(saved)
    for (const { kind, start } of Object.values(periods)) {
      const path = `kind=${kind}&amp;date=${start}`
      expect(before).toContain(`${path}"`)
      expect(after).toContain(`${path}"`)
      expect(after).toContain(`${path}&amp;review=1"`)
    }
    expect(before).not.toMatch(/review=1|计划完成|金额明细|role="progressbar"/)
    expect(after.match(/已复盘/g)).toHaveLength(4)
    const member = render(<BoardResults {...props} person={saved} />)
    expect(member).toContain('已复盘')
    expect(member).not.toContain('href=')
  })

  it('缺失与未制定计划不隐藏其他周期；本人可直接补建或制定，成员只读', () => {
    const partial: BoardPerson = { ...person, year: { status: 'missing', metrics: null }, month: { status: 'pending', metrics: null } }
    const shared = { ...props, person: partial }
    const personal = render(<BoardResults {...shared} personal />)
    expect(personal).toContain('create=year&amp;date=2026-01-01')
    expect(personal).toContain('kind=month&amp;date=2026-12-01')
    expect(personal).not.toMatch(/查看全组|查看月度目标|查看年度目标/)
    const html = render(<BoardResults {...shared} />)
    for (const label of ['查看季度目标商机金额明细', '查看季度目标业绩金额明细', '未创建', '未制定', '查看关键人突破明细']) expect(html).toContain(label)
    expect(html).not.toMatch(/href=|新建计划/)
  })

  it('看板只为已开始的周期提供补建链接，不因选择未来周而隐藏当年入口', () => {
    const missing = { status: 'missing', metrics: null } as const
    const empty = { ...person, year: missing, quarter: missing, month: missing, week: missing }
    const links = (date: string) => render(<BoardResults {...props} person={empty} personal today={date} />)
    expect(links('2025-12-31')).not.toContain('create=')
    expect(links('2026-01-01').match(/create=\w+/g)).toEqual(['create=year'])
    expect(links('2026-12-13')).not.toContain('create=week')
    expect(links('2026-12-14')).toContain('create=week')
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

  it('全组指标独立于成员表，周商机用数量对照而非月目标百分比', () => {
    const html = render(<BoardTeam {...memberProps} kind="month" />)
    expect(html).not.toMatch(/本人姓名|含本人|计划填报|时间进度|查看全组周度/)
    const summary = html.match(/<section aria-label="全组"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? ''
    expect(visible(summary)).toContain('16.00 / 20.00 万元')
    expect(visible(summary)).toContain('6.00 / 10.00 万元')
    expect(summary).toContain('查看全组月度目标商机金额明细')
    expect(summary).toContain('查看全组月度目标业绩金额明细')
    expect(summary).toContain('查看全组任务执行率明细')
    expect(summary).toContain('data-business-table="metrics"')
    const members = html.match(/<table[^>]*aria-label="组内成员"[^>]*>[\s\S]*?<\/table>/)?.[0] ?? ''
    expect(members).toContain('同事姓名')
    expect(members).not.toContain('全组')
    expect(html).toContain('aria-sort="descending"')
    expect(progress(html, '同事姓名 · 本周任务进度')).toBeUndefined()
    expect(progress(html, '全组本周任务进度')).toContain('aria-valuenow="42.86"')
    const week = render(<BoardTeam {...memberProps} kind="week" />)
    expect(week).toContain('未制定')
    expect(week).not.toMatch(/查看全组月度|占月|数量达成率|商机达成率|计划填报/)
    expect(week).toContain('查看全组周度目标商机金额明细')
    expect(visible(week)).toContain('8.00 / 16.00 万元50.00%')
    expect(visible(week)).toContain('商机数量3 / 5')
    expect(week).toContain('查看全组任务执行率明细')
  })

  it('仅本人时仍有全组明细，没有空成员表；空组不显示汇总', () => {
    const solo = render(<BoardTeam {...memberProps} kind="month" data={{ ...data, members: [person] }} />)
    expect(solo).toContain('查看全组月度目标业绩金额明细')
    expect(solo).toContain('组内暂无其他成员')
    expect(solo).not.toContain('aria-label="组内成员"')
    const empty = render(<BoardTeam {...memberProps} kind="month" data={{ ...data, members: [] }} />)
    expect(empty).toContain('当前组暂无成员')
    expect(empty).not.toMatch(/全组|<table/)
  })
})
