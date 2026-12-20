import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import { groupSummary, type BoardPerson, type PlanState } from '../model/board'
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
  projects: { count: 1, goal: 2 }, channels: { count: 1, goal: 1 }, tasks: { count: 2, goal: 4 },
} } satisfies PlanState
const person: BoardPerson = { userId: 'me', name: '本人姓名', year: filled, quarter: filled, month: filled, week: filled }
const group = { id: 'g', name: '一组' }
const peer: BoardPerson = { ...person, userId: 'peer', name: '同事姓名', week: { status: 'pending', metrics: null } }
const summary = groupSummary({ groups: [group], groupId: group.id, canUseChannels: true, periods,
  personal: person, members: [person, peer] })
const display: RangeSelection = { range: 'weekMonth', changeRange: () => {} }
const props = { periods, person, today, display, canUseChannels: true, open: () => {} }
const memberProps = { summary, changeKind: () => {}, openMember: () => {} }
const progress = (html: string, label: string) => html.match(/<[^>]*role="progressbar"[^>]*>/g)
  ?.find((bar) => bar.includes(`aria-label="${label}"`))

describe('统一看板展示契约', () => {
  it('目标概览在本周工作之前，默认只列周月，商机和业绩分开计算并进入对应明细', () => {
    const html = render(<BoardResults {...props} personal={{ team: { ...summary, open: () => {} } }} />)
    expect(html).toContain('目标概览')
    expect(html.indexOf('目标概览')).toBeLessThan(html.indexOf('我的本周工作'))
    expect(html.indexOf('周度目标')).toBeLessThan(html.indexOf('月度目标'))
    expect(html).toContain('季度与年度')
    expect(html).not.toMatch(/年度目标|季度目标|展开季度|任务执行率/)
    for (const label of ['周度', '月度']) {
      for (const metric of ['商机', '业绩']) {
        expect(html).toContain(`查看${label}目标${metric}金额明细`)
        expect(html).toContain(`查看全组${label}目标${metric}金额明细`)
      }
    }
    expect(html).toContain('2/2 人已填报')
    expect(html).toContain('1/2 人已填报')
    expect(html).toContain('已完成 16 万，目标 20 万，达成率 80%')
    expect(html).toContain('已完成 8 万，目标 10 万，达成率 80%')
    expect(html).toContain('已完成 6 万，目标 10 万，达成率 60%')
    expect(html).toContain('已完成 3 万，目标 5 万，达成率 60%')
    expect(html.match(/role="progressbar"/g)).toHaveLength(9)
    expect(progress(html, '本周任务进度')).toContain('aria-valuenow="57.14"')
    expect(html).toContain('已完成 4 / 7 项')
    for (const label of ['还差 2 个', '待跟进 1 个', '已完成', '待完成 2 项']) expect(html).toContain(label)
    expect(html).toContain('查看商机数量明细')
    expect(html).toContain('查看渠道工作明细')
    expect(html).not.toContain('渠道跟进')
    expect(html).toContain('57.14%')
    expect(html).not.toContain('href=')
  })

  it('无人填报时无团队明细和假零；周计划待填写时不展示空工作项', () => {
    const team = groupSummary({ groups: [group], groupId: group.id, canUseChannels: true, periods, personal: peer, members: [peer] })
    const html = render(<BoardResults {...props} person={peer} personal={{ team: { ...team, open: () => {} } }} />)
    expect(html).toContain('0/1 人已填报')
    expect(html).toContain('暂无填报')
    expect(html).toContain('周计划待填写')
    expect(progress(html, '本周任务进度')).toBeUndefined()
    expect(html).not.toMatch(/查看全组周度目标|查看任务执行明细|项目推进|商机数量/)
  })

  it('季年原位替换周月；本人可新建缺失周期，成员只读且不把无权渠道计入任务', () => {
    const partial: BoardPerson = { ...person, year: { status: 'missing', metrics: null }, month: { status: 'pending', metrics: null } }
    const shared = { ...props, person: partial, canUseChannels: false }
    const long = { ...display, range: 'quarterYear' } as const
    const personal = render(<BoardResults {...shared} display={long} personal={{}} />)
    expect(personal).toContain('create=year&amp;date=2026-01-01')
    expect(personal).not.toMatch(/人已填报|查看全组|月度目标|周度目标/)
    expect(render(<BoardResults {...shared} personal={{}} />)).toContain('kind=month&amp;date=2026-12-01')
    const html = render(<BoardResults {...shared} display={long} />)
    expect(html).toContain('查看季度目标商机金额明细')
    expect(html).toContain('查看季度目标业绩金额明细')
    expect(html).toContain('未创建')
    expect(render(<BoardResults {...shared} />)).toContain('待填写')
    expect(html).toContain('受限')
    expect(progress(html, '本周任务进度')).toContain('aria-valuenow="50"')
    expect(html).not.toMatch(/查看渠道工作明细|href=|新建计划|我的本周工作/)
  })

  it('本人和成员表均区分没有计划项与已有计划但完成零项', () => {
    for (const goal of [0, 2]) {
      const week: PlanState = { status: 'filled', metrics: { ...filled.metrics, projects: { count: 0, goal },
        channels: { count: 0, goal: 0 }, tasks: { count: 0, goal: 0 } } }
      const mine = render(<BoardResults {...props} person={{ ...person, week }} personal={{}} />)
      const team = render(<BoardTeam {...memberProps} kind="year" summary={{ ...summary, others: [{ ...peer, week }] }} />)
      for (const bar of [progress(mine, '本周任务进度'), progress(team, '同事姓名 · 本周任务进度')]) {
        if (goal) expect(bar).toContain('aria-valuenow="0"')
        else expect(bar).toBeUndefined()
      }
    }
  })

  it('组员表仅展示选中周期的两组目标、完成和比例，周任务独立，未填报不显示假零', () => {
    const html = render(<BoardTeam {...memberProps} kind="month" />)
    expect(html).not.toMatch(/本人姓名|全组合计|查看全组|待填写/)
    expect(html).toContain('同事姓名')
    expect(progress(html, '同事姓名 · 本周任务进度')).toBeUndefined()
    expect(html).toContain('含本人')
    expect(html).toContain('aria-sort="descending"')
    expect(html.match(/<td\b/g)).toHaveLength(8)
    for (const label of ['商机目标', '商机完成', '业绩目标', '业绩完成', '80%', '60%']) expect(html).toContain(label)
    const week = render(<BoardTeam {...memberProps} kind="week" />)
    expect(week).toContain('待填写')
    expect(week).not.toContain('80%')
  })
})
