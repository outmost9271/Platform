import { describe, expect, it } from 'vitest'
import { activeBid, draftFromSheet, neighborAfterDelete, newBidLine, opinionError, sameDraft, selectBid, submissionIssue, validateSheet } from './bidDraft'
import { costSheetCsv, parseCostSheetCsv } from './costSheetCsv'
import type { ApprovalStep, ProjectQuote } from '../api/projectApi'

const text = (zh: string) => zh
const line = { ...newBidLine(1), name: '咨询服务', unit: '小时', unitPrice: '1.00' }
const draft = { note: '', lines: [line] }
const quote: ProjectQuote = {
  id: 'draft', code: 'BJ0001', projectName: '', status: 'draft', lines: [], note: '', total: 0, steps: [],
  submittedAt: null, submittedBy: null, submittedByName: '', withdrawnBy: null, withdrawnByName: '', withdrawnAt: null,
  customerName: '', approvalRouteId: null, approvalRouteName: null,
}

function check(values: Partial<typeof line>) {
  return validateSheet({ ...draft, lines: [{ ...line, ...values }] }, text)
}

describe('成本单', () => {
  const template = costSheetCsv({ lines: [], note: '' })

  it('允许空单和显式零单价，不接受缺失单价、越界金额或过多明细', () => {
    expect(validateSheet({ lines: [], note: '' }, text, 'cost')).toMatchObject({ total: 0, input: { lines: [] } })
    const free = { ...line, unitPrice: '0' }
    expect(validateSheet({ lines: [free], note: '' }, text, 'cost').input?.lines[0].unitPrice).toBe(0)
    for (const lines of [[{ ...line, unitPrice: '' }], [{ ...line, quantity: '10001', unitPrice: '100000000' }], Array(101).fill(line)]) {
      expect(validateSheet({ lines, note: '' }, text, 'cost').input).toBeNull()
    }
  })

  it('导出再导入保留整单说明、换行、逗号和引号，表格公式按文本写出', () => {
    const saved = { note: '含税，含运费\n第二行', lines: [
      { name: '=1+1', specification: 'A,"B"\nC', quantity: 0.125, unit: '台', unitPrice: 12.34 },
      { name: "'原样", specification: '', quantity: 2, unit: '次', unitPrice: 0 },
    ] }
    const csv = costSheetCsv(saved)
    expect(csv).toContain("'=1+1")
    expect(validateSheet(parseCostSheetCsv(csv, text), text, 'cost').input).toEqual(saved)
    expect(parseCostSheetCsv(costSheetCsv({ lines: [], note: '待确认' }), text)).toEqual({ lines: [], note: '待确认' })
  })

  it('只取新文件的全部明细和说明，错误文件整单拒绝', () => {
    const row = '交换机,标准,1,台,58.60,'
    expect(parseCostSheetCsv(template + row, text)).toEqual({ note: '', lines: [
      { key: 0, name: '交换机', specification: '标准', quantity: '1', unit: '台', unitPrice: '58.60' },
    ] })
    for (const file of [template, row, template + '"缺少结束引号', template + row + '\n服务,,1,次,,',
      template + row + '\n服务,,1,次,1,额外说明', template + row + ',多一列', template + `${row}\n`.repeat(101)]) {
      expect(() => parseCostSheetCsv(file, text)).toThrow()
    }
  })
})

describe('报价草稿', () => {
  it('新增和清空的单价不得转换为零；显式零价行可与非零行一起保存', () => {
    expect(draftFromSheet(quote).lines[0].unitPrice).toBe('')
    for (const price of ['', '  ']) {
      const report = validateSheet({ ...draft, lines: [line, { ...line, key: 2, unitPrice: price }] }, text)
      expect(report.rows[1].errors.unitPrice).toContain('第 2 行')
      expect(report.rows[1].amount).toBeNull()
      expect(report.total).toBeNull()
      expect(report.input).toBeNull()
    }
    const free = { ...line, key: 2, unitPrice: '0' }
    const report = validateSheet({ ...draft, lines: [line, free] }, text)
    expect(report.input?.lines[1]).toEqual({ name: free.name, specification: '', unit: free.unit, quantity: 1, unitPrice: 0 })
    expect(report.total).toBe(1)
    expect(check({ unitPrice: '0' }).input).toBeNull()
  })

  it('逐行按分四舍五入，不能先累加再舍入', () => {
    const halfCent = { ...line, quantity: '0.005' }
    const result = validateSheet({ ...draft, lines: [halfCent, { ...halfCent, key: 2 }] }, text)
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
  it('只在未指定时选择末单，失效链接不替用户选择或操作其他单据', () => {
    const multiple = withQuotes(quote, another)
    expect(selectBid(multiple, owner, null).quote).toBe(another)
    expect(selectBid(multiple, owner, quote.id)).toMatchObject({ quote, canSubmit: true })
    for (const id of ['', 'BJ0001', '1', 'missing']) {
      expect(selectBid(multiple, owner, id)).toMatchObject({ ...readOnly, missing: true, quote: undefined })
    }
    expect(selectBid(withQuotes(), owner, null)).toMatchObject({ ...readOnly, canCreate: true })
    expect(selectBid(withQuotes(), owner, quote.id)).toMatchObject(readOnly)
  })

  it('删除后选相邻下一单，删除末单选上一单，删除最后一单清空选择', () => {
    expect(neighborAfterDelete([quote, another, current], another.id)).toBe(current.id)
    expect(neighborAfterDelete([current, quote], quote.id)).toBe(current.id)
    expect(neighborAfterDelete([quote], quote.id)).toBeNull()
    expect(neighborAfterDelete([current], quote.id)).toBeNull()
  })

  it('仅负责人或管理员可跨阶段新建、复制及编辑非末尾草稿，仅引导采购可提交', () => {
    for (const stage of [1, 2, 3, 4, 5]) {
      const multiple = { ...withQuotes(quote, another), stage }
      for (const actor of [owner, admin]) {
        expect(selectBid(multiple, actor, quote.id)).toMatchObject({
          canCreate: true, canCopy: true, canEdit: true, canSubmit: stage === 4, canWithdraw: false,
        })
      }
      expect(selectBid(multiple, reviewer, quote.id)).toMatchObject(readOnly)
    }
    for (const item of [quote, current, approved]) {
      const closed = { ...withQuotes(item), stage: 6, result: 'won' as const }
      for (const actor of [owner, admin, reviewer]) expect(selectBid(closed, actor, null)).toMatchObject(readOnly)
    }
  })

  it('审批中或通过的单据不因后续草稿失效，驳回和撤回释放提交资格但原单只可复制', () => {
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
