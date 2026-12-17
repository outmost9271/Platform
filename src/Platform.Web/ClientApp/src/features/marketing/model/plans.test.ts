import { describe, expect, it } from 'vitest'
import { entryPath, planReturn, validDate } from '../public/planLinks'
import {
  amountFromPercentage, initialDraft, needsInput, percentageOf, periodFor, planCommand, planHierarchy,
  planTotals, shiftDate, validateDraft, type Plan,
} from './plans'

const period = periodFor('week', '2027-01-01')
const plan: Plan = {
  ...period, id: 'id', version: 4, opportunityCount: 1, opportunityAmount: 0.1,
  opportunities: [
    { id: 'a', name: '新商机甲', amount: 0.1, date: '2026-12-29' },
    { id: 'b', name: '新商机乙', amount: 0.2, date: '2026-12-31' },
  ],
  projects: [
    { id: 'a', name: '推进甲', followUpDate: '2027-01-01' },
    { id: 'c', name: '推进丙', followUpDate: null },
  ],
  channels: [
    { id: 'd', name: '渠道甲', deleted: false, followUpDate: '2026-12-28' },
    { id: 'e', name: '渠道乙', deleted: true, followUpDate: null },
  ],
  tasks: [{ title: '已完成', completed: true }, { title: '待办', completed: false }],
}

describe('市场计划管理', () => {
  it('年、季按自然周期划分，闰年和跨年翻页不串季度', () => {
    expect(periodFor('year', '2028-02-29')).toEqual({ kind: 'year', start: '2028-01-01', end: '2028-12-31' })
    expect(periodFor('quarter', '2028-02-29')).toEqual({ kind: 'quarter', start: '2028-01-01', end: '2028-03-31' })
    expect(periodFor('quarter', '2028-04-01')).toEqual({ kind: 'quarter', start: '2028-04-01', end: '2028-06-30' })
    expect(shiftDate('quarter', '2028-10-01', 1)).toBe('2029-01-01')
    expect(shiftDate('year', '2028-02-29', -1)).toBe('2027-02-28')
  })

  it('跨年周从周一找完整上级链，不以次年或其他季度替代，零金额也代表已创建', () => {
    const year = { ...plan, ...periodFor('year', period.start), opportunityAmount: 100 }
    const quarter = { ...plan, ...periodFor('quarter', period.start), opportunityAmount: 25 }
    const month = { ...plan, ...periodFor('month', period.start), opportunityAmount: 0 }
    expect(planHierarchy(year, []).missing).toBeUndefined()
    expect(planHierarchy(quarter, []).missing).toMatchObject({ kind: 'year', start: '2026-01-01' })
    expect(planHierarchy(period, [month, { ...year, start: '2027-01-01' }]).missing?.kind).toBe('year')
    expect(planHierarchy(period, [year, { ...quarter, start: '2026-07-01' }, month]).missing).toMatchObject({ kind: 'quarter', start: '2026-10-01' })
    expect(planHierarchy(period, [year, quarter]).missing).toMatchObject({ kind: 'month', start: '2026-12-01' })
    expect(planHierarchy(period, [year, quarter, month, plan])).toEqual({ existing: plan, missing: undefined, parentAmount: 0 })
    expect(planHierarchy(month, [year, quarter]).parentAmount).toBe(25)
  })

  it('金额和上级占比双向换算，金额按分四舍五入，零基数不产生无效百分比', () => {
    expect(percentageOf('25', 100)).toBe('25')
    expect(percentageOf('1', 3)).toBe('33.3333')
    expect(percentageOf('0', 100)).toBe('0')
    expect(percentageOf('1', 0)).toBe('')
    expect(percentageOf('0.001', 1)).toBe('')
    expect(amountFromPercentage('33.3333', 3)).toBe('1.00')
    expect(amountFromPercentage('50', 0.01)).toBe('0.01')
    expect(amountFromPercentage('25', 9999999999.99)).toBe('2500000000.00')
    expect(amountFromPercentage('.5', 100)).toBe('0.50')
    expect(amountFromPercentage('10', 0)).toBe('')
    expect(amountFromPercentage('10', null)).toBe('')
    for (const input of ['', '-1', '0.00001', '1e2', '25%']) expect(amountFromPercentage(input, 100)).toBe('')
  })

  it('年季月只校验并提交商机金额，旧月计划的数量和工作项不会回传', () => {
    const draft = { ...initialDraft(plan), percentage: '20', count: '', tasks: [{ title: '', completed: false }] }
    for (const kind of ['year', 'quarter', 'month'] as const) {
      const p = periodFor(kind, period.start)
      expect(validateDraft(draft, kind)).toEqual({ count: false, amount: false, tasks: [] })
      expect(validateDraft({ ...draft, amount: '' }, kind).amount).toBe(true)
      expect(planCommand(p, draft, 1)).toEqual({ kind, date: p.start, version: 1, opportunityAmount: 0.1 })
      expect(planReturn({ workspace: '/projects/plans', ...p })).toBe(`/projects/plans?kind=${kind}&date=${p.start}`)
    }
  })

  it('自然周跨年，闰月和月底切换不跳月，非法地址日期不参与查询', () => {
    expect(period).toEqual({ kind: 'week', start: '2026-12-28', end: '2027-01-03' })
    expect(periodFor('week', '2027-01-03')).toEqual(period)
    expect(periodFor('week', shiftDate('week', '2027-01-03', 1)).start).toBe('2027-01-04')
    expect(periodFor('month', shiftDate('month', '2028-01-31', 1))).toEqual({ kind: 'month', start: '2028-02-01', end: '2028-02-29' })
    expect(validDate('2027-02-29')).toBe(false)
    expect(validDate('2028-02-29')).toBe(true)
  })

  it('明细返回只接受站内计划入口和有效周期，不接收任意目标地址', () => {
    expect(planReturn({ workspace: '/marketing', ...period })).toBe('/marketing?tab=weekly-monthly&kind=week&date=2026-12-28')
    expect(planReturn({ workspace: '/projects/plans', ...period })).toBe('/projects/plans?kind=week&date=2026-12-28')
    expect(planReturn({ workspace: '//example.com', ...period })).toBeUndefined()
    expect(planReturn({ workspace: '/projects/plans', ...period, start: '2026-12-28&redirect=elsewhere' })).toBeUndefined()
  })

  it('新建只定位周期，待填写和明确保存的零目标有不同显示，首次填报带版本零', () => {
    expect(entryPath('/projects/plans', period, true)).toBe('/projects/plans?create=week&date=2026-12-28')
    expect(entryPath('/marketing', period)).toBe('/marketing?tab=weekly-monthly&kind=week&date=2026-12-28')
    const blank = { ...plan, version: 0, opportunityCount: 0, opportunityAmount: 0, projects: [], channels: [], tasks: [] }
    expect(needsInput(blank)).toBe(true)
    expect(initialDraft(blank)).toMatchObject({ count: '', amount: '' })
    const saved = { ...blank, version: 1 }
    expect(needsInput(saved)).toBe(false)
    expect(initialDraft(saved)).toMatchObject({ count: '0', amount: '0' })
    expect(planCommand(period, initialDraft(saved), blank.version)).toMatchObject({ version: 0, opportunityCount: 0, opportunityAmount: 0 })
  })

  it('商机按分汇总并保留超额完成，项目推进只统计数量', () => {
    expect(planTotals(plan)).toEqual({
      opportunities: { count: 2, goal: 1, amount: 0.3, amountGoal: 0.1 },
      projects: { count: 1, goal: 2 },
      channels: { count: 1, goal: 2 }, tasks: { count: 1, goal: 2 },
    })
  })

  it('拒绝空白、越界、精度丢失和空任务，允许显式为零', () => {
    const empty = initialDraft(null)
    expect(validateDraft(empty)).toMatchObject({ count: true, amount: true })
    for (const amount of ['1.001', '-1', '1e2', '10000000000', ' ']) expect(validateDraft({ ...empty, amount }).amount).toBe(true)
    expect(validateDraft({ ...empty, amount: '0', count: '0' })).toEqual({ count: false, amount: false, tasks: [] })
    expect(validateDraft({ ...empty, count: '1000000', amount: '9999999999.99', tasks: [{ title: ' ', completed: false }] }))
      .toEqual({ count: true, amount: false, tasks: [true] })
  })

  it('编辑只写目标、选中编号和手动任务，不能回传伪造的自动业绩', () => {
    const draft = initialDraft(plan)
    draft.tasks = [...draft.tasks, { title: ' 拜访 ', completed: false }]
    expect(planCommand(period, draft, plan.version)).toEqual({
      kind: 'week', date: period.start, version: 4, opportunityCount: 1, opportunityAmount: 0.1,
      projectIds: ['a', 'c'], channelIds: ['d', 'e'], tasks: [...plan.tasks, { title: '拜访', completed: false }],
    })
  })
})
