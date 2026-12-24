import { describe, expect, it } from 'vitest'
import { activeBid, draftFromSheet, priceByMargin, opinionError, sameDraft, selectBid, submissionIssue, validateSheet, type BidDraft } from './bidDraft'
import type { ApprovalStep, ProjectQuote } from '../api/projectApi'

const text = (zh: string) => zh
const line = { key: 1, groupKey: 1, product: '维保', name: '咨询服务', specification: '', unit: '小时', quantity: '1',
  costPrice: '0.80', listPrice: '1.00', taxRate: '6%', remark: '' }
const draft: BidDraft = { note: '', lines: [line], discountRate: '100', partners: [] }
const quote: ProjectQuote = {
  id: 'draft', code: 'BJ0001', projectName: '', status: 'draft', lines: [], note: '', total: 0, steps: [],
  costTotal: 0, discountRate: 100, partners: [],
  submittedAt: null, submittedBy: null, submittedByName: '', withdrawnBy: null, withdrawnByName: '', withdrawnAt: null,
  customerName: '', approvalRouteId: null, approvalRouteName: null,
}

function check(values: Partial<typeof line>) {
  return validateSheet({ ...draft, lines: [{ ...line, ...values }] }, text)
}

describe('代理商定价', () => {
  it('按折后毛利率反算所有原价，不改采购价，折后单价先舍入再按数量汇总', () => {
    const source = { ...draft, discountRate: '80', lines: [{ ...line, costPrice: '80', quantity: '2' }] }
    const calculated = priceByMargin(source, '20', text)
    expect(calculated.lines[0].listPrice).toBe('125')
    expect(source.lines[0].listPrice).toBe('1.00')
    const report = validateSheet(calculated, text)
    expect(report).toMatchObject({ costTotal: 160, listTotal: 250, total: 200, profit: { amount: 40, margin: '20.00%' } })
    expect(report.input?.lines[0]).toMatchObject({ costPrice: 80, listPrice: 125, unitPrice: 100 })
    expect(validateSheet({ ...source, discountRate: '50', lines: [{ ...line, quantity: '5', listPrice: '1.01' }] }, text).total).toBe(2.55)
    expect(validateSheet({ ...calculated, discountRate: '50' }, text).profit?.amount).toBe(-35)
    expect(validateSheet(draftFromSheet({ ...quote, ...report.input! }), text).input).toEqual(report.input)
  })

  it('毛利率和折扣率边界、价格溢出及空成本均不可静默套用', () => {
    for (const margin of ['-1', '100', '', '23.009', '9e1']) expect(() => priceByMargin(draft, margin, text)).toThrow()
    for (const discountRate of ['0', '101', '80.015', '']) {
      expect(validateSheet({ ...draft, discountRate }, text).input).toBeNull()
      expect(() => priceByMargin({ ...draft, discountRate }, '20', text)).toThrow()
    }
    for (const costPrice of ['', '100000000']) expect(() => priceByMargin({ ...draft, lines: [{ ...line, costPrice }] }, '20', text)).toThrow()
    expect(priceByMargin(draft, '0', text).lines[0].listPrice).toBe('0.8')
  })

  it('下游逐层以前一层成交价为成本，不覆盖我司报价，拒绝重复或不完整的渠道', () => {
    const first = { name: '甲', amount: '1.25', contribution: '总包' }
    const second = { name: '乙', amount: '1.2', contribution: '交付' }
    const source = { ...draft, partners: [first, second] }
    const report = validateSheet(source, text)
    expect(report.total).toBe(1)
    expect(report.chain.map(p => p.profit)).toEqual([{ amount: 0.25, margin: '20.00%' }, { amount: -0.05, margin: '-4.17%' }])
    expect(report.input?.partners[1].amount).toBe(1.2)
    for (const partners of [[first, first], [{ ...first, contribution: ' ' }], [{ ...first, amount: '0' }],
      Array.from({ length: 5 }, (_, i) => ({ ...first, name: String(i) }))]) {
      expect(validateSheet({ ...draft, partners }, text).input).toBeNull()
    }
    expect(sameDraft(source, draft)).toBe(false)
  })
})

describe('报价编制', () => {
  it('新增和清空的单价不得转换为零；显式零价行可与非零行一起保存', () => {
    expect(draftFromSheet(quote).lines).toEqual([])
    for (const price of ['', '  ']) {
      const report = validateSheet({ ...draft, lines: [line, { ...line, key: 2, listPrice: price }] }, text)
      expect(report.rows[1].errors.listPrice).toContain('请填写原价')
      expect(check({ costPrice: price })).toMatchObject({ costTotal: null, input: null })
      expect(report.rows[1].amount).toBeNull()
      expect(report.total).toBeNull()
      expect(report.input).toBeNull()
    }
    const free = { ...line, key: 2, listPrice: '0' }
    const report = validateSheet({ ...draft, lines: [line, free] }, text)
    expect(report.input?.lines[1]).toMatchObject({ name: free.name, specification: '', unit: free.unit, quantity: 1, unitPrice: 0 })
    expect(report.total).toBe(1)
    expect(check({ listPrice: '0' }).input).toBeNull()
  })

  it('逐行按分四舍五入，不能先累加再舍入', () => {
    const halfCent = { ...line, quantity: '0.005' }
    const result = validateSheet({ ...draft, lines: [halfCent, { ...halfCent, key: 2 }] }, text)
    expect(result.rows.map((row) => row.amount)).toEqual([0.01, 0.01])
    expect(result.total).toBe(0.02)
    expect(check({ quantity: '0.001' }).totalError).toBeTruthy()
    expect(check({ quantity: '10000', listPrice: '100000000' }).input).not.toBeNull()
    expect(check({ quantity: '10000.001', listPrice: '100000000' }).input).toBeNull()
    expect(check({ quantity: '10000.001', costPrice: '100000000' }).input).toBeNull()
  })

  it('原始数量或价格越界、精度超限时不显示有效合计，也不发出请求数据', () => {
    for (const quantity of ['', '0', '-1', '0.0001', '1000000.001', '1e2', 'Infinity']) {
      expect(check({ quantity })).toMatchObject({ total: null, input: null })
    }
    for (const unitPrice of ['-0.01', '1.009', '100000000.01', '0x10', 'NaN']) {
      expect(check({ listPrice: unitPrice })).toMatchObject({ total: null, input: null })
    }
    expect(check({ quantity: '1000000', listPrice: '0.01' }).total).toBe(10000)
  })

  it('按行验证必填、文本长度和明细条数，不影响合法金额预览', () => {
    for (const field of [{ name: ' ' }, { name: 'a'.repeat(201) }, { unit: '' }, { unit: 'a'.repeat(21) },
      { specification: 'a'.repeat(1001) }]) {
      expect(check(field)).toMatchObject({ total: 1, input: null })
    }
    expect(validateSheet({ ...draft, note: 'a'.repeat(4001) }, text).input).toBeNull()
    expect(validateSheet({ ...draft, lines: [] }, text).input).toBeNull()
    const lines = Array.from({ length: 100 }, (_, key) => ({ ...line, key }))
    expect(validateSheet({ ...draft, lines }, text).input?.lines).toHaveLength(100)
    expect(validateSheet({ ...draft, lines: [...lines, line] }, text).input).toBeNull()
  })

  it('比较内容而非临时行键，改回初始值不再拦截离开', () => {
    const restored = { ...draft, lines: [{ ...line, key: 9 }] }
    expect(sameDraft(draft, restored)).toBe(true)
    expect(sameDraft(draft, { ...restored, note: '说明' })).toBe(false)
    expect(sameDraft(draft, { ...draft, lines: [{ ...line, listPrice: '' }] })).toBe(false)
  })
})

const owner = { isAdmin: false, canApprove: false, userId: 'sales' }
const admin = { isAdmin: true, canApprove: true, userId: 'admin' }
const project = { stage: 4, result: 'open' as const, ownerId: 'sales', content: { quotes: [quote] } }
const first: ApprovalStep = {
  userId: 'a', userName: '甲', label: '初审', status: 'approved', opinion: '', decidedAt: 1,
}
const current: ProjectQuote = {
  ...quote, id: 'submitted', code: 'BJ0002', status: 'pending', submittedBy: 'sales', submittedByName: '销售', submittedAt: 1,
  approvalRouteId: 'route', approvalRouteName: '标准审批',
  steps: [first, { ...first, label: '终审', status: 'pending', userId: 'b', userName: '乙', decidedAt: null }],
}
const reviewer = { userId: 'b', isAdmin: false, canApprove: true }
const readOnly = { canCreate: false, canCopy: false, canEdit: false, canSubmit: false, canWithdraw: false, decisionStep: null }
const another = { ...quote, id: 'another', code: 'BJ0003' }
const approved: ProjectQuote = { ...current, status: 'approved', steps: current.steps.map((step) => ({ ...step, status: 'approved', decidedAt: 2 })) }
const withQuotes = (...quotes: ProjectQuote[]) => ({ ...project, content: { quotes } })

describe('独立报价单与审批权限', () => {
  it('无单号只展示列表，失效链接不替用户选择或操作其他单据', () => {
    const multiple = withQuotes(quote, another)
    expect(selectBid(multiple, owner, null)).toMatchObject({ ...readOnly, quote: undefined, missing: false, canCreate: true })
    expect(selectBid(withQuotes(current), reviewer, null)).toMatchObject({ ...readOnly, quote: undefined, missing: false })
    expect(selectBid(multiple, owner, quote.id)).toMatchObject({ quote, canSubmit: true })
    for (const id of ['', 'BJ0001', '1', 'missing']) {
      expect(selectBid(multiple, owner, id)).toMatchObject({ ...readOnly, missing: true, quote: undefined })
    }
    expect(selectBid(withQuotes(), owner, null)).toMatchObject({ ...readOnly, canCreate: true })
    expect(selectBid(withQuotes(), owner, quote.id)).toMatchObject(readOnly)
  })

  it('仅负责人或管理员可跨阶段新建、复制及编辑非末尾的编制中报价，仅引导采购可提交', () => {
    for (const stage of [1, 2, 3, 4, 5, 6]) {
      const multiple = { ...withQuotes(quote, another), stage }
      for (const actor of [owner, admin]) {
        expect(selectBid(multiple, actor, quote.id)).toMatchObject({
          canCreate: true, canCopy: true, canEdit: true, canSubmit: stage === 4, canWithdraw: false,
        })
      }
      expect(selectBid(multiple, reviewer, quote.id)).toMatchObject(readOnly)
    }
    for (const item of [quote, current, approved]) {
      const closed = { ...withQuotes(item), stage: 7, result: 'won' as const }
      for (const actor of [owner, admin, reviewer]) {
        expect(selectBid(closed, actor, null)).toMatchObject(readOnly)
        expect(selectBid(closed, actor, item.id)).toMatchObject(readOnly)
      }
    }
  })

  it('审批中或通过的单据不因新建报价失效，驳回和撤回释放提交资格但原单只可复制', () => {
    for (const status of ['pending', 'approved', 'rejected', 'withdrawn'] as const) {
      const submitted = { ...current, status }
      const multiple = withQuotes(submitted, quote)
      const active = status === 'pending' || status === 'approved'
      expect(activeBid(multiple.content.quotes)).toBe(active ? submitted : undefined)
      expect(selectBid(multiple, owner, quote.id)).toMatchObject({ canEdit: true, canSubmit: !active })
      expect(selectBid(multiple, owner, submitted.id)).toMatchObject({
        canCreate: true, canCopy: true, canEdit: false, canSubmit: false, canWithdraw: active, decisionStep: null,
      })
    }
  })

  it('审批中原提交人、新负责人或管理员可撤，通过后仅原提交人可撤，非引导采购均不能撤', () => {
    const newOwner = { ...owner, userId: 'new-owner' }
    for (const submitted of [current, approved]) {
      const reassigned = { ...withQuotes(submitted, another), ownerId: newOwner.userId }
      expect(selectBid(reassigned, owner, submitted.id)).toMatchObject({ ...readOnly, canWithdraw: true })
      for (const actor of [newOwner, admin]) {
        expect(selectBid(reassigned, actor, submitted.id).canWithdraw).toBe(submitted.status === 'pending')
      }
      for (const stage of [1, 5]) {
        expect(selectBid({ ...reassigned, stage }, owner, submitted.id)).toMatchObject(readOnly)
        expect(selectBid({ ...reassigned, stage }, admin, submitted.id)).toMatchObject({ canCopy: true, canWithdraw: false })
      }
    }
  })

  it('待审批单不必在末尾，仅允许有权限的当前级指定人员处理，级别从零开始', () => {
    const pending = withQuotes(current, quote)
    expect(selectBid(pending, reviewer, current.id).decisionStep).toBe(1)
    expect(selectBid(pending, reviewer, quote.id)).toMatchObject(readOnly)
    expect(selectBid(pending, admin, current.id).decisionStep).toBeNull()
    expect(selectBid(pending, { ...reviewer, userId: 'a' }, current.id)).toMatchObject(readOnly)
    expect(selectBid(pending, { ...reviewer, canApprove: false }, current.id)).toMatchObject(readOnly)
    expect(selectBid({ ...pending, stage: 5 }, reviewer, current.id)).toMatchObject(readOnly)
    expect(selectBid(withQuotes({ ...current, submittedBy: reviewer.userId }), reviewer, null).decisionStep).toBeNull()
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
