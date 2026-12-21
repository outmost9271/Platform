import { describe, expect, it } from 'vitest'
import { carryCandidates, previousEntry } from './carryWork'
import { entryFromPlan, periodFor } from './plans'
import { changeDecision, checkDecision, newReview, projectCheck, reconcile, reviewStatus, type Review } from './review'

function fixture(): Review {
  const customer = { customerId: 'a', customerName: '甲', description: '拜访' }
  const follow = { followUps: 1, mine: 1, lastDate: '2026-04-13' }
  const deal = { ...customer, id: 'one', name: '扩容', amount: 100, date: '2026-04-15' }
  return { evidenceKey: 'key', closedAt: null, userId: 'me', userName: '用户', input: null, evidence: {
    plan: {
      id: 'week', version: 1, kind: 'week', start: '2026-04-13', end: '2026-04-19', opportunityAmount: 0,
      performanceGoal: 0, completedPerformance: 0, opportunityCount: 1, opportunityItems: [{ ...customer, name: deal.name, amount: 0 }],
      opportunities: [deal], projects: [{ id: 'other', name: '立项', currentStage: 1, targetStage: 4, stagePath: [1, 4], followUpDate: follow.lastDate, description: '跟进' }],
      breakthroughs: [{ ...customer, contacts: [{ id: 'x', name: '经理' }], followUpDate: follow.lastDate }],
    }, parentAmount: 1000, deals: [deal], wins: [], children: [],
    projects: [{ ...follow, stage: 4, pathChanged: false, result: null, rolledBack: false }],
    contacts: [[{ ...follow, id: 'x', name: '经理' }]],
  } }
}

describe('完结核对', () => {
  it('按客户及唯一同名预选；数量达标不等于计划落实，跨客户和重名不自动认领', () => {
    const review = fixture()
    const e = review.evidence
    expect(newReview(review).decisions[0].projectIds).toEqual(['one'])
    e.deals[0].customerId = 'another'
    const result = reviewStatus(e, newReview(review))
    expect(result).toMatchObject({ missed: false, matched: 0, improve: true })
    expect(result.pending[0].kind).toBe('opportunities')
    e.deals[0].customerId = 'a'
    e.deals.push({ ...e.deals[0], id: 'two' })
    expect(newReview(review).decisions[0].projectIds).toEqual([])
    e.deals.pop()
    e.plan.opportunityItems.push(e.plan.opportunityItems[0])
    const duplicate = newReview(review)
    expect(duplicate.decisions[1].projectIds).toEqual([])
    duplicate.decisions[0].projectIds = ['one']
    duplicate.decisions[1].projectIds = ['one']
    expect(reviewStatus(e, duplicate).pending[0].index).toBe(1)
  })

  it('周商机数量已达标但金额不足，仍需说明未达原因与改进措施', () => {
    const review = fixture()
    const { plan, deals } = review.evidence
    plan.opportunityAmount = 10_000
    plan.opportunityItems[0].amount = plan.opportunityAmount
    const input = { ...newReview(review), summary: '本周复盘' }
    expect(reviewStatus(review.evidence, input)).toMatchObject({ missed: true, improve: true, missingField: 'reason' })
    deals[0].amount = 10_000
    expect(reviewStatus(review.evidence, input).missed).toBe(false)
  })

  it('目标阶段、执行人、变更路径和输单分别核对，无法还原的阶段不是达成', () => {
    const e = fixture().evidence
    const project = e.projects[0]
    expect(projectCheck(e, 0)).toMatchObject({ reached: true, needsAction: false })
    project.mine = 0
    expect(projectCheck(e, 0)).toMatchObject({ joint: true, needsAction: true })
    project.mine = 1
    project.stage = null
    expect(projectCheck(e, 0).reached).toBe(false)
    Object.assign(project, { stage: 6, pathChanged: true })
    expect(projectCheck(e, 0).reached).toBe(false)
    Object.assign(project, { result: 'lost', pathChanged: false })
    expect(projectCheck(e, 0)).toMatchObject({ reached: true, needsAction: true })
  })

  it('仅他人覆盖时需要协作说明；本人全覆盖仍要确认突破效果', () => {
    const review = fixture()
    const e = review.evidence
    const input = newReview(review)
    const row = input.decisions[2]
    expect(reviewStatus(e, input).pending).toEqual([row])
    const done = { ...row, outcome: 'achieved' }
    expect(checkDecision(e, done).missing).toBe(false)
    e.contacts[0][0].mine = 0
    const joint = changeDecision(e, input, done).decisions[2]
    expect(joint.action).toBe('joint')
    expect(checkDecision(e, joint).missing).toBe(true)
    expect(checkDecision(e, { ...joint, reason: '共同拜访' }).missing).toBe(false)
    e.contacts[0][0].followUps = 0
    expect(checkDecision(e, done).effectMissing).toBe(true)
  })

  it('仅从相邻已完结周期带入明确延续且不与本期重复的工作', () => {
    const review = fixture()
    const { plan } = review.evidence
    review.closedAt = Date.parse('2026-04-20T01:00:00Z')
    review.input = newReview(review)
    review.input.decisions[1].action = 'carry'
    const source = { ...entryFromPlan(plan), closedAt: review.closedAt }
    const list = { items: [source], requestToken: '' }
    const next = periodFor('week', '2026-04-20')
    expect(previousEntry(list, next, null)).toBe(source)
    expect(previousEntry(list, periodFor('week', '2026-04-27'), null)).toBeUndefined()
    const empty = { opportunityItems: [], projects: [], breakthroughs: [] }
    const response = { review, requestToken: '', live: null }
    expect(carryCandidates(source, response, empty, [], new Map())).toEqual({ ...empty, projects: plan.projects })
    expect(carryCandidates(source, response, plan, [], new Map())).toEqual(empty)
  })

  it('重读后只沿用同一依据的标记，变动后保留文字但重新匹配；未填报不能当作已达标', () => {
    const review = fixture()
    const draft = { ...newReview(review), summary: '复盘' }
    draft.decisions[0].projectIds = []
    expect(reconcile(review, draft)).toBe(draft)
    review.evidenceKey = 'changed'
    const result = reconcile(review, draft)
    expect(result.summary).toBe('复盘')
    expect(result.decisions[0].projectIds).toEqual(['one'])
    review.evidence.plan.version = 0
    expect(reviewStatus(review.evidence, result)).toMatchObject({ missed: true, improve: true, missingField: 'reason' })
  })
})
