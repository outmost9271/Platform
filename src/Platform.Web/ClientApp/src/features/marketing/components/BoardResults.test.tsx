import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import type { BoardPerson, PlanState } from '../model/board'
import { periodFor, planKinds, type PlanKind } from '../model/plans'
import { planTabParams } from '../public/planLinks'
import { BoardCompletion } from './BoardCompletion'
import { completionByOwner, filterWork, groupProgress, workTotals, type WorkItem } from '../model/completion'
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
  grossProfit: { amount: 1234.56, amountGoal: 2000 },
  projects: { count: 1, goal: 2 }, breakthroughs: { count: 2, goal: 5 },
} } satisfies PlanState
const weekly = { status: 'filled', metrics: { ...filled.metrics,
  opportunities: { ...filled.metrics.opportunities, amountGoal: 160000 },
} } satisfies PlanState
const pending = { status: 'pending', metrics: null } as const
const missing = { status: 'missing', metrics: null } as const
const person: BoardPerson = { userId: 'me', name: '本人姓名', year: filled, quarter: filled, month: filled, week: weekly }
const group = { id: 'g', name: '一组' }
const peer: BoardPerson = { ...person, userId: 'peer', name: '同事姓名', week: pending }
const data = { groups: [group], groupId: group.id, canUseChannels: true, periods, personal: person, members: [person, peer] }
const individual = (kind: PlanKind, owner = person, personal = true, date = today) =>
  render(<BoardResults period={periods[kind]} person={owner} today={date} personal={personal} open={() => {}} />)
const team = (kind: PlanKind, members = data.members) =>
  render(<BoardTeam data={{ ...data, members }} period={periods[kind]} today={today} openTotal={() => {}} openMember={() => {}} />)
const progress = (html: string, label: string) => html.match(/<[^>]*role="progressbar"[^>]*>/g)
  ?.find((bar) => bar.includes(`aria-label="${label}"`))
const visible = (html: string) => html.replace(/<[^>]+>/g, '')

describe('单周期计划看板', () => {
  it('按工作项判定完成，未完成分类与说明状态可独立核对，筛选覆盖所有成员', () => {
    const base: WorkItem = { type: 'projects', userId: 'me', userName: '本人', index: 0, name: '一期', customerName: '客户甲',
      date: null, category: 'noFollowUp', completed: false, explained: false }
    const items: WorkItem[] = [base, { ...base, index: 1, category: null, completed: true },
      { ...base, type: 'opportunities', category: 'adjust', explained: true },
      { ...base, type: 'opportunities', index: 1, category: 'unmatched' },
      { ...base, type: 'breakthroughs', category: 'partialBreakthrough', userId: 'other', userName: '同事' }]
    expect(workTotals(items)).toMatchObject({ all: 5, done: 1, open: 4, explained: 1, needed: 3, rate: 20 })
    expect(workTotals([]).rate).toBeNull()
    expect(filterWork(items, { status: 'open', type: 'opportunities' }, null, '')).toEqual([items[3], items[2]])
    expect(filterWork(items, { status: 'open' }, 'adjust', '客户甲')).toEqual([items[2]])
    expect(filterWork(items, { status: 'needed' }, null, '同事')).toEqual([items[4]])
    expect(filterWork(items, { status: 'explained' }, null, '')).toEqual([items[2]])
    expect(filterWork(items, { status: 'done' }, null, '')).toEqual([items[1]])
    const members = [person, { ...person, userId: 'other' }, { ...person, userId: 'empty' }, peer]
    const split = completionByOwner(items, members, periods.week)
    expect(split.plans).toEqual({ complete: 0, partial: 1, unfinished: 1, empty: 1 })
    expect(split.progress.get('me')).toMatchObject({ done: 1, open: 3 })
    expect(split.progress.has('peer')).toBe(false)
    const html = render(<BoardCompletion items={items} period={periods.week} open={() => {}} />)
    expect(html).toContain('查看未完成明细，4 项')
    expect(visible(html)).toContain('完成率20.00%')
    for (const label of ['未匹配项目 1', '调整计划 1', '本期未跟进 1', '部分突破 1']) expect(visible(html)).toContain(label)
    const month = render(<BoardCompletion items={[base]} period={periods.month} open={() => {}} />)
    expect(month).toContain('项目推进')
    expect(month).not.toMatch(/商机工作|本周/)
  })

  it('团队已制定与已复盘分开计数，待复盘和逾期按截止日区分', () => {
    const members = [person, peer, { ...peer, week: missing }, { ...peer, week: { ...weekly, reviewedAt: 1 } }]
    expect(groupProgress(members, periods.week, '2026-12-22')).toMatchObject({
      created: 3, filled: 2, missing: 1, pending: 1, due: 1, overdue: 0, reviewed: 1,
    })
    expect(groupProgress(members, periods.week, '2026-12-23')).toMatchObject({ due: 0, overdue: 1, reviewed: 1 })
  })

  it('个人、团队和只读成员只展示当前周期，切换看板保留维度，计划管理不接收筛选', () => {
    for (const kind of planKinds) {
      const params = planTabParams('team', today, kind)
      expect(params.get('kind')).toBe(kind === 'week' ? null : kind)
      expect(planTabParams('personal', today, kind).get('kind')).toBe(params.get('kind'))
      expect(planTabParams('weekly-monthly', today, kind).toString()).toBe('tab=weekly-monthly')
      for (const html of [individual(kind), team(kind), individual(kind, person, false)]) {
        expect(html.match(/data-period="\w+"/g)).toEqual([`data-period="${kind}"`])
        expect(html.match(/金额明细"/g)).toHaveLength(3)
        expect(html).toContain('毛利金额明细')
        expect(visible(html)).toContain('实际毛利 / 预估毛利')
        expect(html).not.toMatch(/时间进度|还差|待突破|待跟进|占月|已达标/)
        if (kind !== 'week') expect(html).not.toMatch(/本周|任务执行率|商机数量|项目推进|关键人突破/)
      }
    }
  })

  it('周任务执行只含项目与突破，工作项保留可点击明细与完成计数', () => {
    const html = individual('week')
    expect(visible(html)).toContain('3.00 / 5.00 万元')
    expect(progress(html, '本周任务进度')).toContain('aria-valuenow="42.86"')
    expect(html).toContain('已完成 3 / 7 项')
    expect(html).toContain('查看任务执行率明细')
    expect(visible(html)).toMatch(/商机工作3 \/ 5.*项目推进1 \/ 2.*关键人突破2 \/ 5/)
    expect(html.match(/查看(?:商机工作|项目推进|关键人突破)明细/g)).toEqual(['查看商机工作明细', '查看项目推进明细', '查看关键人突破明细'])
    expect(html).toContain('当前阶段达到或超过目标阶段，且本周有项目跟进')
    expect(html).toContain('标为「已达成」的关键人突破跟进')
  })

  it('周商机用周目标，月目标为零或未建时仍显示实际金额，不画无目标进度', () => {
    const withoutTarget = { ...filled, metrics: { ...filled.metrics,
      opportunities: { ...filled.metrics.opportunities, amountGoal: 0 },
    } }
    for (const month of [filled, withoutTarget, missing]) {
      const html = individual('week', { ...person, month })
      expect(html).toContain('已完成 8.00 万元，目标 16.00 万元，达成率 50.00%')
      expect(visible(html)).toContain('8.00 / 16.00 万元')
      expect(progress(html, '周度目标商机金额 · 达成率')).toContain('aria-valuenow="50"')
    }
    const html = individual('month', { ...person, month: withoutTarget })
    expect(visible(html)).toContain('8.00 / 0.00 万元达成率 —')
    expect(progress(html, '月度目标商机金额 · 达成率')).toBeUndefined()
  })

  it('毛利按元展示，亏损不抹零，进度条下限为零，零毛利仍计达成率', () => {
    for (const amount of [-125.25, 0]) {
      const week = { ...weekly, metrics: { ...weekly.metrics, grossProfit: { amount, amountGoal: 100 } } }
      const html = individual('week', { ...person, week })
      const rate = amount === 0 ? '0.00%' : '-125.25%'
      expect(html).toContain(`实际毛利 ${amount} 元，预估毛利 100 元，达成率 ${rate}`)
      const bar = progress(html, '周度目标毛利金额 · 达成率')
      expect(bar).toContain('aria-valuenow="0"')
      expect(bar).toContain(`aria-valuetext="${rate}"`)
    }
  })

  it('个人、成员与团队商机保留到分，金额和达成率使用同一份数据', () => {
    const week = { ...weekly, metrics: { ...weekly.metrics,
      opportunities: { ...weekly.metrics.opportunities, amount: 0.01, amountGoal: 0.02 },
    } }
    const mine = individual('week', { ...person, week })
    expect(mine).toContain('已完成 0.000001 万元，目标 0.000002 万元，达成率 50.00%')
    const group = visible(team('week', [person, { ...peer, week }]))
    expect(group).toContain('0.000001 / 0.000002 万元')
    expect(group).toContain('8.000001 / 16.000002 万元达成率 50.00%')
  })

  it('商机金额按需扩展小数位，业绩和百分比仍固定两位，超额只截断进度条', () => {
    const month: PlanState = { status: 'filled', metrics: { ...filled.metrics,
      opportunities: { count: 3, goal: 5, amount: 159740, amountGoal: 100000 }, performance: { amount: 100, amountGoal: 10000 },
    } }
    const html = individual('month', { ...person, month })
    expect(progress(html, '月度目标商机金额 · 达成率')).toContain('aria-valuenow="100"')
    expect(progress(html, '月度目标商机金额 · 达成率')).toContain('aria-valuetext="159.74%"')
    expect(visible(html)).toContain('15.974 / 10.00 万元达成率 159.74%')
    expect(visible(html)).toContain('0.01 / 1.00 万元达成率 1.00%')
    expect(visible(html)).toContain('1,234.56 / 2,000 元达成率 61.73%')
  })

  it('只为本期已开始的缺失计划提供补建，待制定不显示假零或检视入口，成员只读', () => {
    for (const kind of planKinds) {
      const path = `${kind}&amp;date=${periods[kind].start}`
      const empty = { ...person, [kind]: missing }
      expect(individual(kind, empty)).toContain(`create=${path}`)
      expect(individual(kind, empty, true, '2025-12-31')).not.toContain('create=')
      const draft = { ...person, [kind]: pending }
      const before = individual(kind, draft)
      expect(before).toContain(`kind=${path}"`)
      expect(before).toContain('未制定')
      expect(before).not.toMatch(/review=1|计划检视|金额明细|role="progressbar"|本周工作/)
      const saved = { ...person, [kind]: { ...filled, reviewedAt: Date.parse('2027-01-01T04:00:00Z') } }
      const after = individual(kind, saved, true, '2027-01-02')
      expect(after).toContain(`kind=${path}"`)
      expect(after).toContain(`kind=${path}&amp;review=1"`)
      expect(visible(after)).toContain('计划检视')
      expect(after.match(/已复盘/g)).toHaveLength(1)
      for (const owner of [empty, draft, saved]) expect(individual(kind, owner, false)).not.toContain('href=')
    }
  })

  it('本人和成员表均区分无计划项与已有计划但完成零项', () => {
    for (const goal of [0, 2]) {
      const week: PlanState = { status: 'filled', metrics: { ...weekly.metrics, projects: { count: 0, goal },
        breakthroughs: { count: 0, goal: 0 }, performance: { amount: 0, amountGoal: 12000.01 } } }
      const mine = individual('week', { ...person, week })
      const members = team('week', [person, { ...peer, week }])
      expect(progress(mine, '周度目标业绩金额 · 达成率')).toContain('aria-valuenow="0"')
      expect(visible(mine)).toContain('0.00 / 1.20 万元达成率 0.00%')
      for (const bar of [progress(mine, '本周任务进度'), progress(members, '同事姓名 · 本周任务进度')]) {
        if (goal) expect(bar).toContain('aria-valuenow="0"')
        else expect(bar).toBeUndefined()
      }
    }
  })

  it('全组汇总在成员表前，周度显示本周任务与商机数量，月度按商机达成率排序', () => {
    const html = team('month')
    expect(html).not.toMatch(/本人姓名|含本人|计划填报|查看全组周度/)
    const summary = html.match(/<section aria-label="全组"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? ''
    expect(visible(summary)).toContain('16.00 / 20.00 万元')
    expect(visible(summary)).toContain('6.00 / 10.00 万元')
    expect(summary).toContain('查看全组月度目标商机金额明细')
    expect(summary).toContain('查看全组月度目标业绩金额明细')
    expect(summary).toContain('查看全组月度目标毛利金额明细')
    expect(visible(summary)).toContain('2,469.12 / 4,000 元')
    const members = html.match(/<table[^>]*aria-label="组内成员"[^>]*>[\s\S]*?<\/table>/)?.[0] ?? ''
    expect(members).toContain('data-business-table="metrics"')
    expect(members).toContain('同事姓名')
    expect(visible(members)).toContain('1,234.56 / 2,000 元61.73%')
    expect(members).not.toContain('全组')
    expect(members).toContain('aria-sort="descending"')
    const week = team('week')
    expect(week).toContain('未制定')
    expect(week).not.toMatch(/查看全组月度|占月|数量达成率|商机达成率|计划填报/)
    expect(week).toContain('查看全组周度目标商机金额明细')
    expect(visible(week)).toContain('8.00 / 16.00 万元达成率 50.00%')
    expect(visible(week)).toContain('商机数量 3 / 5')
    expect(week).toContain('查看全组任务执行率明细')
    expect(progress(week, '全组本周任务进度')).toContain('aria-valuenow="42.86"')
  })

  it('无填报不显示全组明细，只有本人仍有全组指标，空组不展示成员表', () => {
    const unplanned = team('week', [peer])
    expect(unplanned).toContain('暂无已制定的计划')
    expect(unplanned).not.toMatch(/查看全组|0 万/)
    const solo = team('month', [person])
    expect(solo).toContain('查看全组月度目标业绩金额明细')
    expect(solo).toContain('组内暂无其他成员')
    expect(solo).not.toContain('aria-label="组内成员"')
    const empty = team('month', [])
    expect(empty).toContain('当前组暂无成员')
    expect(empty).not.toMatch(/查看全组|<table/)
  })
})
