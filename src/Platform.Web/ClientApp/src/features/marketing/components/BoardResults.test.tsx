import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import type { BoardOverview, BoardPerson, PlanState } from '../model/board'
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
  projects: { count: 1, goal: 2 }, breakthroughs: { count: 2, goal: 5 },
} }
const person: BoardPerson = { userId: 'me', name: '本人姓名', year: filled, quarter: filled, month: filled, week: filled }
const group = { id: 'g', name: '一组' }

describe('统一看板展示契约', () => {
  it('同屏展示四个时间进度、差额和周工作；周商机金额与数量有各自的焦点入口', () => {
    const html = render(<BoardResults periods={periods} person={person} personal today={today} open={() => {}} />)
    for (const label of ['年度', '季度', '月度', '周度']) expect(html).toContain(`查看${label}目标商机金额明细`)
    expect(html.match(/距目标还差 2 万/g)).toHaveLength(4)
    expect(html.match(/时间进度 [\d.]+%/g)).toHaveLength(4)
    expect(html).toContain('我的本周工作')
    for (const label of ['商机数量', '项目推进', '关键人突破']) expect(html).toContain(`查看${label}明细`)
    expect(html).not.toMatch(/渠道工作|其他工作|无渠道权限/)
    expect(html).toContain('60%')
    expect(html).toContain('40%')
    expect(html).toContain('42.86%')
    expect(html).not.toContain('href=')
  })

  it('成员弹窗没有新建或填写链接，周工作与本人按相同口径统计', () => {
    const partial: BoardPerson = { ...person, year: { status: 'missing', metrics: null }, month: { status: 'pending', metrics: null } }
    const content = (personal: boolean) => render(<BoardResults periods={periods} person={partial} today={today}
      personal={personal} open={() => {}} />)
    expect(content(true)).toContain('create=year&amp;date=2026-01-01')
    expect(content(true)).toContain('kind=month&amp;date=2026-12-01')
    const html = content(false)
    expect(html).toContain('未创建')
    expect(html).toContain('待填写')
    expect(html).toContain('查看关键人突破明细')
    expect(html).toContain('42.86%')
    expect(html).not.toMatch(/受限|href=|新建计划|我的本周工作/)
  })

  it('组员列表不会重复展示本人，表尾合计仍计算本人，各周期可单独查看明细', () => {
    const data: BoardOverview = { groups: [group], groupId: group.id, canUseChannels: false, periods,
      personal: person, members: [person, { ...person, userId: 'peer', name: '同事姓名' }] }
    const html = render(<BoardTeam data={data} group={group} changeGroup={() => {}} openMember={() => {}} openTotal={() => {}} />)
    expect(html).not.toContain('本人姓名')
    expect(html).toContain('同事姓名')
    expect(html).toContain('含本人')
    expect(html).toContain('16 万 / 20 万')
    expect(html).toContain('3 / 7 项')
    expect(html).toContain('6 / 14 项')
    expect(html).toContain('aria-sort="descending"')
    expect(html.match(/aria-label="查看全组/g)).toHaveLength(5)
  })
})
