import { describe, expect, it } from 'vitest'
import { candidates, changeDecision, checkDecision, hasChanges, newReview, reconcile, type Review } from './review'

function fixture(): Review {
  const customer = { customerId: 'a', customerName: '甲', description: '拜访' }
  const deal = { ...customer, id: 'one', name: '扩容', amount: 100, date: '2026-04-15' }
  return { evidenceKey: 'key', input: null, evidence: {
    plan: {
      id: 'week', version: 1, kind: 'week', start: '2026-04-13', end: '2026-04-19', opportunityAmount: 0,
      performanceGoal: 0, completedPerformance: 0, grossProfitGoal: 1, completedGrossProfit: 0,
      opportunityCount: 1, opportunityItems: [{ ...customer, name: deal.name, amount: 0 }],
      opportunities: [deal], projects: [{ id: 'other', name: '立项', currentStage: 1, targetStage: 7, stagePath: [1, 4, 6],
        actualStage: 7, completed: true, followUpDate: deal.date, description: '跟进' }],
      breakthroughs: [{ ...customer, contacts: [{ id: 'x', name: '经理' }], followUpDate: deal.date }],
    }, deals: [deal],
  } }
}

describe('计划完成', () => {
  it('同客户唯一同名也不自动匹配，排除跨客户、跨期和重复项目，清空后才能分配给其他商机', () => {
    const review = fixture()
    const { plan, deals } = review.evidence
    plan.opportunityItems.push(plan.opportunityItems[0])
    deals.push({ ...deals[0], id: 'two', customerId: 'b' }, { ...deals[0], id: 'three', date: '2026-04-20' })
    expect(candidates(review.evidence, 0)).toEqual([deals[0]])
    const draft = newReview(review)
    const [first, second] = draft.decisions
    expect(first).toEqual({ kind: 'opportunities', index: 0, projectId: null, action: '', reason: '' })
    expect(changeDecision(review.evidence, draft, { ...first, projectId: 'two' })).toBe(draft)
    const matched = changeDecision(review.evidence, draft, { ...first, projectId: 'one', action: 'adjust', reason: '变更' })
    expect(matched.decisions[0]).toEqual({ ...first, projectId: 'one' })
    expect(checkDecision(plan, matched.decisions[0])).toMatchObject({ completed: true, missing: false })
    const duplicate = { ...second, projectId: 'one' }
    expect(changeDecision(review.evidence, matched, duplicate)).toBe(matched)
    const cleared = changeDecision(review.evidence, matched, first)
    expect(changeDecision(review.evidence, cleared, duplicate).decisions[1]).toEqual(duplicate)
  })

  it('无项目时仅接受调整计划或不再跟进，原因说明必填且最多 1000 字，已说明不计为完成', () => {
    const review = fixture()
    const { plan } = review.evidence
    const [row] = newReview(review).decisions
    for (const action of ['', 'other']) expect(checkDecision(plan, { ...row, action, reason: '变更' }).missing).toBe(true)
    for (const action of ['adjust', 'stop']) {
      for (const reason of ['  ', '字'.repeat(1001)]) expect(checkDecision(plan, { ...row, action, reason }).missing).toBe(true)
      expect(checkDecision(plan, { ...row, action, reason: '字'.repeat(1000) })).toMatchObject({ completed: false, missing: false })
    }
  })

  it.each(['year', 'quarter', 'month', 'week'] as const)('%s 按项目完成标志和关键人成功跟进日期判断，未完成只填说明', (kind) => {
    const review = fixture()
    const { plan } = review.evidence
    plan.kind = kind
    const draft = newReview(review)
    expect(draft.decisions.some((row) => row.kind === 'opportunities')).toBe(kind === 'week')
    const work = draft.decisions.filter((row) => row.kind !== 'opportunities')
    expect(work.map((row) => row.kind)).toEqual(['projects', 'breakthroughs'])
    for (const row of work) expect(checkDecision(plan, row)).toMatchObject({ completed: true, missing: false })
    plan.projects[0] = { ...plan.projects[0], actualStage: 6, completed: false }
    plan.breakthroughs[0].followUpDate = null
    for (const row of work) {
      expect(checkDecision(plan, row)).toMatchObject({ completed: false, missing: true, missingAction: false })
      expect(checkDecision(plan, { ...row, reason: '待约时间' })).toMatchObject({ completed: false, missing: false })
    }
  })

  it('回显保存结果使用最新依据，清除失效匹配和已自动完成项的原因，不跨计划版本套用', () => {
    const review = fixture()
    const { plan } = review.evidence
    plan.projects[0].completed = false
    review.input = newReview(review)
    review.input.decisions[0].projectId = 'one'
    review.input.decisions[1].reason = '未达到目标'
    review.evidenceKey = 'latest'
    expect(newReview(review)).toEqual({ ...review.input, evidenceKey: 'latest' })
    plan.projects[0].completed = true
    review.evidence.deals = []
    const next = newReview(review)
    expect(next.decisions[0].projectId).toBeNull()
    expect(next.decisions[1].reason).toBe('')
    plan.version++
    review.input.decisions[0].reason = '旧说明'
    expect(newReview(review).decisions[0].reason).toBe('')
  })

  it('刷新合并互不影响的修改，同项冲突、匹配失效和版本变化不能覆盖输入', () => {
    const review = fixture()
    review.evidence.plan.projects[0].completed = false
    const base = newReview(review)
    const draft = changeDecision(review.evidence, base, { ...base.decisions[0], projectId: 'one' })
    review.input = changeDecision(review.evidence, base, { ...base.decisions[1], reason: '延期' })
    review.evidenceKey = 'latest'
    const merged = reconcile(review, base, draft)
    expect(merged?.evidenceKey).toBe('latest')
    expect(merged?.decisions[0].projectId).toBe('one')
    expect(merged?.decisions[1].reason).toBe('延期')
    expect(hasChanges(base, draft)).toBe(true)
    expect(hasChanges(base, newReview({ ...review, input: null }))).toBe(false)
    review.input = changeDecision(review.evidence, base, { ...base.decisions[0], action: 'stop', reason: '已取消' })
    expect(reconcile(review, base, draft)).toBeNull()
    review.input = null
    review.evidence.deals = []
    expect(reconcile(review, base, draft)).toBeNull()
    review.evidence.plan.version++
    expect(reconcile(review, base, { ...draft, decisions: [{ ...base.decisions[0], reason: '延期' }, ...base.decisions.slice(1)] })).toBeNull()
  })
})
