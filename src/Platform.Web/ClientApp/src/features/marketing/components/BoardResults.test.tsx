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
const filled: PlanState = { status: 'filled', metrics: {
  opportunities: { count: 3, goal: 5, amount: 80000, amountGoal: 100000 },
  projects: { count: 1, goal: 2 }, channels: { count: 1, goal: 1 }, tasks: { count: 2, goal: 4 },
} }
const person: BoardPerson = { userId: 'me', name: '本人姓名', year: filled, quarter: filled, month: filled, week: filled }
const group = { id: 'g', name: '一组' }
const peer: BoardPerson = { ...person, userId: 'peer', name: '同事姓名', week: { status: 'pending', metrics: null } }
const summary = groupSummary({ groups: [group], groupId: group.id, canUseChannels: true, periods,
  personal: person, members: [person, peer] })
const display = { expanded: false, toggle: () => {} }
const props = { periods, person, today, canUseChannels: true, open: () => {} }
const progress = (html: string, label: string) => html.match(/<[^>]*role="progressbar"[^>]*>/g)
  ?.find((bar) => bar.includes(`aria-label="${label}"`))

describe('统一看板展示契约', () => {
  it('默认对照个人与团队月周目标，分别计算填报人数，保留周工作和商机数量入口', () => {
    const html = render(<BoardResults {...props} personal={{ ...display, team: { ...summary, open: () => {} } }} />)
    expect(html).toContain('展开季度和年度')
    expect(html).not.toMatch(/年度目标|季度目标|全组任务执行率/)
    for (const label of ['月度', '周度']) {
      expect(html).toContain(`查看${label}目标商机金额明细`)
      expect(html).toContain(`查看全组${label}目标明细`)
    }
    expect(html).toContain('2/2 人已填报')
    expect(html).toContain('1/2 人已填报')
    expect(html).toContain('已完成 16 万，目标 20 万，达成率 80%')
    expect(html).toContain('已完成 8 万，目标 10 万，达成率 80%')
    expect(html.match(/role="progressbar"/g)).toHaveLength(5)
    expect(progress(html, '任务执行率')).toContain('aria-valuenow="57.14"')
    expect(html).toContain('我的本周工作')
    for (const label of ['还差 2 个', '待跟进 1 个', '已完成', '待完成 2 项']) expect(html).toContain(label)
    expect(html).toContain('查看商机数量明细')
    expect(html).toContain('查看渠道工作明细')
    expect(html).not.toContain('渠道跟进')
    expect(html).toContain('57.14%')
    expect(html).not.toContain('href=')
  })

  it('无人填报时无团队明细和假零；周计划待填写时不展示空工作项', () => {
    const team = groupSummary({ groups: [group], groupId: group.id, canUseChannels: true, periods, personal: peer, members: [peer] })
    const html = render(<BoardResults {...props} person={peer} personal={{ ...display, team: { ...team, open: () => {} } }} />)
    expect(html).toContain('0/1 人已填报')
    expect(html).toContain('暂无填报')
    expect(html).toContain('周计划待填写')
    expect(progress(html, '任务执行率')).toBeUndefined()
    expect(html).not.toMatch(/查看全组周度目标|查看任务执行率|项目推进|商机数量/)
  })

  it('展开后可新建年季计划；成员弹窗完整只读，渠道受限时不出现渠道入口且剔除该指标', () => {
    const partial: BoardPerson = { ...person, year: { status: 'missing', metrics: null }, month: { status: 'pending', metrics: null } }
    const shared = { ...props, person: partial, canUseChannels: false }
    const personal = render(<BoardResults {...shared} personal={{ ...display, expanded: true }} />)
    expect(personal).toContain('create=year&amp;date=2026-01-01')
    expect(personal).toContain('kind=month&amp;date=2026-12-01')
    expect(personal).not.toMatch(/人已填报|查看全组/)
    const html = render(<BoardResults {...shared} />)
    expect(html).toContain('查看季度目标商机金额明细')
    expect(html).toContain('未创建')
    expect(html).toContain('待填写')
    expect(html).toContain('受限')
    expect(html).toContain('50%')
    expect(progress(html, '任务执行率')).toContain('aria-valuenow="50"')
    expect(html).not.toMatch(/查看渠道工作明细|href=|新建计划|我的本周工作/)
  })

  it('本人和成员表均区分没有计划项与已有计划但完成零项', () => {
    for (const goal of [0, 2]) {
      const week: PlanState = { status: 'filled', metrics: { ...filled.metrics, projects: { count: 0, goal },
        channels: { count: 0, goal: 0 }, tasks: { count: 0, goal: 0 } } }
      const mine = render(<BoardResults {...props} person={{ ...person, week }} personal={display} />)
      const team = render(<BoardTeam summary={{ ...summary, others: [{ ...peer, week }] }} expanded openMember={() => {}} />)
      for (const bar of [progress(mine, '任务执行率'), progress(team, '同事姓名 · 任务执行率')]) {
        if (goal) expect(bar).toContain('aria-valuenow="0"')
        else expect(bar).toBeUndefined()
      }
    }
  })

  it('组员单行展示月周金额和达成率，年季列随展开状态显示，不再重复本人及合计', () => {
    const content = (expanded: boolean) => render(<BoardTeam summary={summary} expanded={expanded} openMember={() => {}} />)
    const html = content(false)
    expect(html).not.toMatch(/本人姓名|全组合计|查看全组|年度商机金额|季度商机金额/)
    expect(html).toContain('同事姓名')
    expect(progress(html, '同事姓名 · 任务执行率')).toBeUndefined()
    expect(html).toContain('含本人')
    expect(html).toContain('待填写')
    expect(html).toContain('aria-sort="descending"')
    expect(html.match(/<td\b/g)).toHaveLength(6)
    const expanded = content(true)
    expect(expanded).toContain('季度商机金额')
    expect(expanded).toContain('年度商机金额')
  })
})
