import { describe, expect, it } from 'vitest'
import { draftFromQuote, newBidLine, opinionError, sameDraft, selectBid, submissionIssue, validateBid } from './bidDraft'
import type { ApprovalStep, ProjectQuote } from '../api/projectApi'

const text = (zh: string) => zh
const line = { ...newBidLine(1), name: '咨询服务', unit: '小时', unitPrice: '1.00' }
const draft = { note: '', lines: [line] }
const quote: ProjectQuote = {
  revision: 1, status: 'draft', lines: [], note: '', total: 0, steps: [],
  submittedAt: null, submittedBy: null, customerName: '', approvalRouteId: null, approvalRouteName: null,
}

function check(values: Partial<typeof line>) {
  return validateBid({ ...draft, lines: [{ ...line, ...values }] }, text)
}

describe('报价草稿', () => {
  it('新增和清空的单价不得转换为零；显式零价行可与非零行一起保存', () => {
    expect(draftFromQuote(quote).lines[0].unitPrice).toBe('')
    for (const price of ['', '  ']) {
      const report = validateBid({ ...draft, lines: [line, { ...line, key: 2, unitPrice: price }] }, text)
      expect(report.rows[1].errors.unitPrice).toContain('第 2 行')
      expect(report.rows[1].amount).toBeNull()
      expect(report.total).toBeNull()
      expect(report.input).toBeNull()
    }
    const free = { ...line, key: 2, unitPrice: '0' }
    const report = validateBid({ ...draft, lines: [line, free] }, text)
    expect(report.input?.lines[1]).toEqual({ name: free.name, specification: '', unit: free.unit, quantity: 1, unitPrice: 0 })
    expect(report.total).toBe(1)
    expect(check({ unitPrice: '0' }).input).toBeNull()
  })

  it('逐行按分四舍五入，不能先累加再舍入', () => {
    const halfCent = { ...line, quantity: '0.005' }
    const result = validateBid({ ...draft, lines: [halfCent, { ...halfCent, key: 2 }] }, text)
    expect(result.rows.map((row) => row.amount)).toEqual([0.01, 0.01])
    expect(result.total).toBe(0.02)
    expect(check({ quantity: '0.001' }).totalError).toBeTruthy()
    expect(check({ quantity: '10000', unitPrice: '100000000' }).input).not.toBeNull()
    expect(check({ quantity: '10000.001', unitPrice: '100000000' }).input).toBeNull()
  })

  it('原始数量或价格越界、精度超限时不显示有效合计，也不发出请求数据', () => {
    for (const quantity of ['', '0', '-1', '0.0001', '1000000.001', '1e2', 'Infinity']) {
      expect(check({ quantity })).toMatchObject({ total: null, input: null })
    }
    for (const unitPrice of ['-0.01', '1.009', '100000000.01', '0x10', 'NaN']) {
      expect(check({ unitPrice })).toMatchObject({ total: null, input: null })
    }
    expect(check({ quantity: '1000000', unitPrice: '0.01' }).total).toBe(10000)
  })

  it('按行验证必填、文本长度和明细条数，不影响合法金额预览', () => {
    for (const field of [{ name: ' ' }, { name: 'a'.repeat(201) }, { unit: '' }, { unit: 'a'.repeat(21) },
      { specification: 'a'.repeat(1001) }]) {
      expect(check(field)).toMatchObject({ total: 1, input: null })
    }
    expect(validateBid({ ...draft, note: 'a'.repeat(4001) }, text).input).toBeNull()
    expect(validateBid({ ...draft, lines: [] }, text).input).toBeNull()
    const lines = Array.from({ length: 100 }, (_, key) => ({ ...line, key }))
    expect(validateBid({ ...draft, lines }, text).input?.lines).toHaveLength(100)
    expect(validateBid({ ...draft, lines: [...lines, line] }, text).input).toBeNull()
  })

  it('比较内容而非临时行键，改回初始值不再拦截离开', () => {
    const restored = { ...draft, lines: [{ ...line, key: 9 }] }
    expect(sameDraft(draft, restored)).toBe(true)
    expect(sameDraft(draft, { ...restored, note: '说明' })).toBe(false)
    expect(sameDraft(draft, { ...draft, lines: [{ ...line, unitPrice: '' }] })).toBe(false)
  })
})

const owner = { isAdmin: false, canApprove: false, userId: 'sales' }
const admin = { isAdmin: true, canApprove: true, userId: 'admin' }
const project = { stage: 4, result: 'open' as const, ownerId: 'sales', content: { quotes: [quote] } }
const first: ApprovalStep = {
  userId: 'a', userName: '甲', label: '初审', status: 'approved', opinion: '', decidedAt: 1,
}
const current: ProjectQuote = {
  ...quote, revision: 2, status: 'pending', submittedBy: 'sales', submittedAt: 1,
  approvalRouteId: 'route', approvalRouteName: '标准审批',
  steps: [first, { ...first, label: '终审', status: 'pending', userId: 'b', userName: '乙', decidedAt: null }],
}
const reviewer = { userId: 'b', isAdmin: false, canApprove: true }
const readOnly = { canEdit: false, canRevise: false, decisionStep: null }

describe('轮次与审批权限', () => {
  it('仅缺省轮次选择最新，找不到指定轮次时禁止回退、创建和决策', () => {
    expect(selectBid(project, owner, null).canEdit).toBe(true)
    for (const revision of ['', '01', '2', '1x']) {
      expect(selectBid(project, owner, revision)).toMatchObject({ ...readOnly, missing: true, quote: undefined })
    }
    const empty = { ...project, content: { quotes: [] } }
    expect(selectBid(empty, owner, null).canRevise).toBe(true)
    expect(selectBid(empty, owner, '1')).toMatchObject(readOnly)
  })

  it('只有负责人和管理员可编辑引导采购阶段草稿，历史与完结项目只读', () => {
    expect(selectBid(project, reviewer, null)).toMatchObject(readOnly)
    expect(selectBid(project, admin, '1').canEdit).toBe(true)
    const approved: ProjectQuote = { ...current, status: 'approved' }
    const history = { ...project, content: { quotes: [approved, { ...quote, revision: 3 }] } }
    expect(selectBid(history, admin, '2')).toMatchObject({ ...readOnly, historical: true })
    const done = { ...project, content: { quotes: [approved] } }
    expect(selectBid(done, owner, '2').canRevise).toBe(true)
    expect(selectBid({ ...done, stage: 6, result: 'won' }, admin, null)).toMatchObject(readOnly)
  })

  it('引导采购之前和进入投标策略之后均不可编制、修订或审批报价', () => {
    for (const stage of [1, 2, 3, 5]) {
      const otherStage = { ...project, stage }
      expect(selectBid({ ...otherStage, content: { quotes: [] } }, admin, null)).toMatchObject(readOnly)
      expect(selectBid(otherStage, owner, null)).toMatchObject(readOnly)
      expect(selectBid({ ...otherStage, content: { quotes: [{ ...quote, status: 'approved' }] } }, owner, null)).toMatchObject(readOnly)
      expect(selectBid({ ...otherStage, content: { quotes: [current] } }, reviewer, null)).toMatchObject(readOnly)
    }
  })

  it('只允许有审批权限的当前级指定人员处理，提交时使用从零开始的级别', () => {
    const pending = { ...project, content: { quotes: [current] } }
    expect(selectBid(pending, reviewer, null).decisionStep).toBe(1)
    expect(selectBid(pending, admin, null)).toMatchObject(readOnly)
    expect(selectBid(pending, { ...reviewer, userId: 'a' }, null)).toMatchObject(readOnly)
    expect(selectBid(pending, { ...reviewer, canApprove: false }, null)).toMatchObject(readOnly)
    const history = { ...project, content: { quotes: [current, { ...quote, revision: 3 }] } }
    expect(selectBid(history, reviewer, '2')).toMatchObject(readOnly)
  })

  it('阻止重复、停用及本人参与的审批链', () => {
    const users = current.steps.map((step) => ({ id: step.userId, name: step.userName }))
    expect(submissionIssue(current.steps, { ...owner, users }, text)).toBeNull()
    expect(submissionIssue(current.steps, { ...reviewer, users }, text)).toBeTruthy()
    expect(submissionIssue(current.steps, { ...owner, users: users.slice(1) }, text)).toBeTruthy()
    expect(submissionIssue([first, first], { ...owner, users }, text)).toBeTruthy()
  })

  it('通过可以不填意见，驳回要求非空白意见，原文最多 2000 字', () => {
    expect(opinionError('', true, text)).toBeUndefined()
    expect(opinionError(' \n\t', false, text)).toBeTruthy()
    expect(opinionError('改'.repeat(2000), false, text)).toBeUndefined()
    expect(opinionError('改'.repeat(2001), true, text)).toBeTruthy()
  })
})
