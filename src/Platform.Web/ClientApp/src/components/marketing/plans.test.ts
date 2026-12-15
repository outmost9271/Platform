import { describe, expect, it } from 'vitest'
import { entryPath, initialDraft, needsInput, periodFor, planCommand, planReturn, planTotals, shiftDate, validDate, validateDraft, type Plan } from './plans'

const period = periodFor('week', '2027-01-01')
const plan: Plan = {
  ...period, id: 'id', version: 4, opportunityCount: 1, opportunityAmount: 0.1,
  opportunities: [
    { id: 'a', name: '新商机甲', amount: 0.1, date: '2026-12-29' },
    { id: 'b', name: '新商机乙', amount: 0.2, date: '2026-12-31' },
  ],
  projects: [
    { id: 'a', name: '推进甲', amount: 0.1, followUpDate: '2027-01-01' },
    { id: 'c', name: '推进丙', amount: 0.2, followUpDate: null },
  ],
  channels: [
    { id: 'd', name: '渠道甲', deleted: false, followUpDate: '2026-12-28' },
    { id: 'e', name: '渠道乙', deleted: true, followUpDate: null },
  ],
  tasks: [{ title: '已完成', completed: true }, { title: '待办', completed: false }],
}

describe('市场工作周月计划', () => {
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

  it('按分汇总，保留超额商机，仅计入已跟进项目的快照金额', () => {
    expect(planTotals(plan)).toEqual({
      opportunities: { count: 2, goal: 1, amount: 0.3, amountGoal: 0.1 },
      projects: { count: 1, goal: 2, amount: 0.1, amountGoal: 0.3 },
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
