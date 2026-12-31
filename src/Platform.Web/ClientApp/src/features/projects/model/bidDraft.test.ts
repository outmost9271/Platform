import { describe, expect, it } from 'vitest'
import {
  activeBid, draftFromSheet, firstBidIssue, opinionError, sameDraft, selectBid, simpleDraftFromSheet, submissionIssue,
  validateSheet, validateSimpleBid, type BidDraft, type BidLine,
} from './bidDraft'
import { projectQuotes } from './workflow'
import { defaultPricing, priceByMargin, replaceProducts, switchPricing } from './quotePricing'
import { editDeal, removeChannel, type DealField } from './contractChain'
import type { ApprovalStep, ProjectQuote } from '../api/projectApi'

const text = (zh: string) => zh
const line: BidLine = { key: 1, groupKey: 1, category: 'service', product: '维保', name: '咨询服务', specification: '', unit: '小时', quantity: '1',
  costPrice: '0.80', unitPrice: '1.00', taxRate: '6%', remark: '' }
const draft: BidDraft = { note: '', lines: [line], pricing: defaultPricing(), partners: [], companyRoles: [], winningTier: 0 }
const quote: ProjectQuote = {
  id: 'draft', code: 'BJ0001', projectName: '', status: 'draft', lines: [], note: '', total: 0, steps: [],
  costTotal: 0, pricing: { mode: 'discount', gateway: 0, cloud: 0, service: 0, total: 0, rates: { gateway: 1, cloud: 1, service: 1 } }, partners: [],
  companyRoles: [], winningTier: 0, submittedAt: null, submittedBy: null, submittedByName: '', withdrawnBy: null, withdrawnByName: '', withdrawnAt: null,
  customerName: '', approvalRouteId: null, approvalRouteName: null,
}

function savedQuote(input: NonNullable<ReturnType<typeof validateSheet>['input']>): ProjectQuote {
  return { ...quote, ...input, partners: input.partners.map(item => ({ ...item, name: item.channelId && `渠道 ${item.channelId}` })) }
}

function check(values: Partial<typeof line>) {
  return validateSheet({ ...draft, lines: [{ ...line, ...values }] }, text)
}

describe('简易报价整单金额', () => {
  const simple = simpleDraftFromSheet({ ...quote, kind: 'simple', total: 100.01, costTotal: 80 })
  const adjust = (field: 'profit' | 'margin', value: string, total = simple.total) =>
    validateSimpleBid({ ...simple, total, adjustment: { field, value } }, text)

  it('以保存金额为准，不用毛利率反算原值，也不提交明细或派生字段', () => {
    const report = validateSimpleBid(simple, text)
    expect(report.input).toEqual({ total: 100.01, costTotal: 80 })
    expect(report.profit).toEqual({ amount: 20.01, margin: '20.01%' })
    expect(validateSimpleBid({ total: '1000000000000', costTotal: '0' }, text).profit).toEqual({ amount: 1e12, margin: '100.00%' })
    expect(validateSimpleBid({ total: '0.01', costTotal: '1000000000000' }, text).input).toEqual({ total: 0.01, costTotal: 1e12 })
  })

  it('改毛利或毛利率保持出货价，按分舍入后重算实际毛利率，允许亏损和零成本', () => {
    expect(adjust('profit', '-0.01').input).toEqual({ total: 100.01, costTotal: 100.02 })
    expect(adjust('margin', '100').input).toEqual({ total: 100.01, costTotal: 0 })
    expect(adjust('margin', '50', '0.03')).toMatchObject({ costTotal: 0.01, profit: { amount: 0.02, margin: '66.67%' } })
    expect(adjust('margin', '-50', '0.03')).toMatchObject({ costTotal: 0.05, profit: { amount: -0.02, margin: '-66.67%' } })
    expect(adjust('profit', '0').profit).toEqual({ amount: 0, margin: '0.00%' })
  })

  it('未完成或越界输入不能按旧金额保存', () => {
    for (const raw of ['', '-1', '1e2', '0.001', '1000000000000.01']) {
      expect(validateSimpleBid({ ...simple, total: raw }, text).input).toBeNull()
      expect(validateSimpleBid({ ...simple, costTotal: raw }, text).input).toBeNull()
    }
    expect(validateSimpleBid({ ...simple, total: '0' }, text).input).toBeNull()
    for (const raw of ['-', '2.345', '100.02', '-1000000000000']) expect(adjust('profit', raw).input).toBeNull()
    for (const raw of ['', '-0.123', '100.01', '-1e9']) expect(adjust('margin', raw).input).toBeNull()
    expect(adjust('margin', '-1', '1000000000000').input).toBeNull()
  })
})

describe('代理商定价', () => {
  const pricingFor = (service: string) => ({ ...defaultPricing(), rates: { gateway: '1', cloud: '1', service } })

  it('原厂折扣率单独保存；销售单价只按采购单价和目标毛利率计算', () => {
    const source = { ...draft, pricing: pricingFor('0.2'), lines: [{ ...line, costPrice: '80', quantity: '2', unitPrice: '' }] }
    expect(validateSheet(source, text)).toMatchObject({ costTotal: 160, total: null, input: null })
    const calculated = priceByMargin(source, 'service', '20', text)
    expect(calculated.lines[0].unitPrice).toBe('100')
    expect(source.lines[0].unitPrice).toBe('')
    const report = validateSheet(calculated, text)
    expect(report).toMatchObject({ costTotal: 160, total: 200, profit: { amount: 40, margin: '20.00%' } })
    expect(report.input?.lines[0]).toMatchObject({ costPrice: 80, unitPrice: 100, amount: 200 })
    expect(report.input?.lines[0]).not.toHaveProperty('listPrice')
    expect(report).not.toHaveProperty('listTotal')
    expect(report.input?.pricing.rates.service).toBe(0.2)
    expect(validateSheet(draftFromSheet(savedQuote(report.input!)), text).input).toEqual(report.input)
    expect(sameDraft(calculated, { ...calculated, pricing: pricingFor('0.5') })).toBe(false)
  })

  it('折扣率允许千分位和边界值，最大采购单价不受折扣率影响', () => {
    for (const service of ['0.001', '0.123', '1']) {
      const report = validateSheet({ ...draft, pricing: pricingFor(service), lines: [{ ...line, costPrice: '100000000' }] }, text)
      expect(report.input?.pricing.rates.service).toBe(Number(service))
      expect(report.costTotal).toBe(100000000)
    }
  })

  it('毛利率和折扣率边界、价格溢出及空成本均不可静默套用', () => {
    for (const margin of ['-1', '100', '', '23.009', '9e1']) expect(() => priceByMargin(draft, 'service', margin, text)).toThrow()
    for (const service of ['0', '80', '0.0001', '0.1234', '1.001', '-0.2', '0.2%', '1e-3', '']) {
      const report = validateSheet({ ...draft, pricing: pricingFor(service) }, text)
      expect(report).toMatchObject({ input: null, costTotal: 0.8, total: 1 })
      expect(report.rateErrors.service).toBeTruthy()
    }
    for (const costPrice of ['', '100000000']) expect(() => priceByMargin({ ...draft, lines: [{ ...line, costPrice }] }, 'service', '20', text)).toThrow()
    expect(priceByMargin(draft, 'service', '0', text).lines[0].unitPrice).toBe('0.8')
  })

  it('下游逐层以前一层成交价为成本，不覆盖我司报价，拒绝重复或不完整的渠道', () => {
    const first = { channelId: 'a', name: '甲', amount: '1.25', roles: ['集成总包', '商务推进'] }
    const second = { channelId: 'b', name: '乙', amount: '1.2', roles: ['实施交付'] }
    const source = { ...draft, partners: [first, second], companyRoles: ['售前支持'], winningTier: 2 }
    const report = validateSheet(source, text)
    expect(report.total).toBe(1)
    expect(report.chain.map(p => p.profit)).toEqual([{ amount: 0.25, margin: '20.00%' }, { amount: -0.05, margin: '-4.17%' }])
    expect(report.input?.partners[1].amount).toBe(1.2)
    expect(report.input?.partners[0].roles).toEqual(first.roles)
    expect(validateSheet(draftFromSheet(savedQuote(report.input!)), text).input).toEqual(report.input)
    expect(report.input?.partners[0]).toEqual({ channelId: 'a', amount: 1.25, roles: first.roles })
    expect(validateSheet(source, text, new Set(['a'])).chain[1].errors.channelId).toContain('失效')
    expect(validateSheet(source, text, new Set(['a'])).input).toBeNull()
    expect(validateSheet(source, text, new Set(['b', 'a'])).input).toEqual(report.input)
    expect(sameDraft(source, { ...source, partners: [{ ...first, name: '更名' }, second] })).toBe(true)
    expect(sameDraft(source, { ...source, partners: [{ ...first, channelId: 'c' }, second] })).toBe(false)
    for (const partners of [[first, { ...second, channelId: 'a' }], [{ ...first, channelId: '' }], [{ ...first, roles: [] }], [{ ...first, amount: '0' }],
      [{ ...first, roles: ['集成总包', '集成总包'] }], [{ ...first, roles: ['未知'] }],
      Array.from({ length: 5 }, (_, i) => ({ ...first, channelId: String(i), name: String(i) }))]) {
      expect(validateSheet({ ...draft, partners }, text).input).toBeNull()
    }
    expect(sameDraft(source, draft)).toBe(false)
  })

  it('无渠道权限时按原位保留多个隐藏引用，不把名称写回请求', () => {
    const masked = { channelId: null, name: null, roles: ['实施交付'], amount: '1.5' }
    const result = validateSheet({ ...draft, partners: [masked, { ...masked, amount: '2' }] }, text)
    expect(result.input?.partners).toEqual([{ channelId: null, roles: masked.roles, amount: 1.5 }, { channelId: null, roles: masked.roles, amount: 2 }])
  })
})

describe('签约层级与三项联算', () => {
  const source = { ...draft, companyRoles: ['售前支持'], winningTier: 2, partners: [
    { channelId: 'a', name: '甲', amount: '1.25', roles: ['过单垫资'] }, { channelId: 'b', name: '乙', amount: '2', roles: ['中标投标', '售后维保'] },
  ] }
  function edit(current: BidDraft, tier: number, field: DealField, raw: string) {
    const report = validateSheet(current, text)
    return editDeal(current, tier, field, raw, tier ? report.chain[tier - 1] : { purchase: report.costTotal, sale: report.total })
  }

  it('删除前序渠道保留中标对象，删除中标行回到我司，毛利按新的上一层重算', () => {
    const removed = removeChannel(source, 1)
    expect(removed.winningTier).toBe(1)
    expect(removed.partners[0].name).toBe('乙')
    expect(validateSheet(removed, text).chain[0].profit).toEqual({ amount: 1, margin: '50.00%' })
    expect(removeChannel(removed, 1)).toMatchObject({ winningTier: 0, partners: [] })
    expect(removeChannel(source, 0)).toBe(source)
    for (const winningTier of [-1, 1.5, 3]) expect(validateSheet({ ...source, winningTier }, text).input).toBeNull()
    expect(validateSheet({ ...source, companyRoles: ['未知'] }, text).input).toBeNull()
    expect(sameDraft(source, { ...source, winningTier: 0 })).toBe(false)
    expect(sameDraft(source, { ...source, companyRoles: [] })).toBe(false)
  })

  it('任一字段反算我司售价，按整单总价回填到物料，保留原厂折扣与渠道成交额', () => {
    for (const [field, raw] of [['amount', '1.60'], ['profit', '0.80'], ['margin', '50']] as const) {
      const result = validateSheet(edit(source, 0, field, raw), text)
      expect(result.input?.pricing).toMatchObject({ mode: 'total', total: 1.6, rates: quote.pricing.rates })
      expect(result.input?.lines[0]).toMatchObject({ unitPrice: 1.6, amount: 1.6 })
      expect(result.profit).toEqual({ amount: 0.8, margin: '50.00%' })
      expect(result.chain[0]).toMatchObject({ purchase: 1.6, sale: 1.25, profit: { amount: -0.35 } })
    }
  })

  it('渠道支持负毛利和按分舍入；仅保存成交金额，不修改上游报价', () => {
    for (const [field, raw] of [['amount', '0.8'], ['profit', '-0.2'], ['margin', '-25']] as const) {
      const result = validateSheet(edit(source, 1, field, raw), text)
      expect(result.total).toBe(1)
      expect(result.chain[0].profit).toEqual({ amount: -0.2, margin: '-25.00%' })
      expect(result.chain[1].purchase).toBe(0.8)
      expect(result.input?.partners[0]).toEqual({ channelId: 'a', amount: 0.8, roles: ['过单垫资'] })
    }
    expect(validateSheet(edit(source, 1, 'margin', '30'), text).chain[0].sale).toBe(1.43)
  })

  it('空值、毛利率达到 100%、缺失基数、非正成交金额均阻止保存，可改用其他字段纠正', () => {
    for (const [field, raw] of [['amount', ''], ['profit', '-1'], ['profit', '-'], ['margin', '100'], ['margin', '0.123']] as const) {
      const invalid = edit(source, 1, field, raw)
      expect(validateSheet(invalid, text).input).toBeNull()
      expect(sameDraft(source, invalid)).toBe(false)
      expect(validateSheet(edit(invalid, 1, 'profit', '0.25'), text).input).toBeTruthy()
    }
    const invalid = edit(source, 0, 'margin', '100')
    expect(validateSheet(invalid, text)).toMatchObject({ total: null, input: null })
    expect(edit(invalid, 1, 'profit', '10').partners[0].issue?.reason).toBe('base')
    const repriced = replaceProducts(invalid, [{ ...line, unitPrice: '1.1' }])
    expect(validateSheet(repriced, text).total).toBe(1.1)
    expect(edit({ ...source, lines: [{ ...line, costPrice: '0' }] }, 0, 'margin', '20').companyIssue?.reason).toBe('zeroCost')
  })
})

describe('分类与总价报价', () => {
  const rates = { gateway: '0.8', cloud: '0.2', service: '0.5' }
  const mixed: BidDraft = { ...draft, pricing: { ...defaultPricing(), rates }, lines: [
    { ...line, category: 'gateway', groupKey: 1, key: 1 }, { ...line, category: 'cloud', groupKey: 2, key: 2 },
    { ...line, category: 'service', groupKey: 3, key: 3 }, { ...line, category: 'gateway', groupKey: 4, key: 4 },
  ] }
  const subtotal = (gateway: string, cloud: string, service: string): BidDraft => ({ ...mixed,
    pricing: { mode: 'categoryTotal', rates, gateway, cloud, service, total: '0' } })
  const project = (total: string): BidDraft => ({ ...mixed, pricing: { mode: 'total', rates, gateway: '0', cloud: '0', service: '0', total } })

  it('分类汇总实际采购成本，毛利率测算只更新指定分类，同名产品不合并', () => {
    const report = validateSheet(mixed, text)
    expect(report.breakdown.map(row => row.costTotal)).toEqual([1.6, 0.8, 0.8])
    expect(report.total).toBe(4)
    expect(priceByMargin(mixed, 'gateway', '50', text).lines.map(row => row.unitPrice)).toEqual(['1.6', '1.00', '1.00', '1.6'])
    expect(check({ category: '' }).input).toBeNull()
    expect(validateSheet({ ...draft, lines: [line, { ...line, key: 2, category: 'cloud' }] }, text).input).toBeNull()
  })

  it('按分类分配余分，单个分类允许免费，反算分项总价不修改其他分类', () => {
    const source = subtotal('1.01', '0', '1.55')
    const result = validateSheet(source, text)
    expect(result.input?.lines.map(row => row.amount)).toEqual([0.51, 0, 1.55, 0.5])
    expect(result.total).toBe(2.56)
    expect(priceByMargin(source, 'gateway', '20', text).pricing).toEqual({ ...source.pricing, gateway: '2' })
    expect(validateSheet(draftFromSheet(savedQuote(result.input!)), text).input).toEqual(result.input)
    expect(replaceProducts(source, [source.lines[1]]).pricing.gateway).toBe('0')
    const switched = switchPricing(source, result, 'discount')
    expect(switched.pricing).toEqual({ ...defaultPricing(), rates })
    expect(validateSheet(switched, text).total).toBe(2.56)
  })

  it('项目总价不按舍入后的单价回乘，尾分按余数和原行序分摊，不分给零采购成本行', () => {
    const source = project('10')
    source.lines = [{ ...line, quantity: '3' }, { ...line, key: 2, costPrice: '0' }]
    const report = validateSheet(source, text)
    expect(report.input?.lines[0]).toMatchObject({ unitPrice: 3.33, amount: 10 })
    expect(report.input?.lines[1].amount).toBe(0)
    expect(report.total).toBe(10)
    expect(validateSheet(project('0.03'), text).input?.lines.map(row => row.amount)).toEqual([0.01, 0.01, 0.01, 0])
    const unequal = { ...project('0.02'), lines: [line, { ...line, key: 2, costPrice: '3' }, { ...line, key: 3, costPrice: '6' }] }
    expect(validateSheet(unequal, text).input?.lines.map(row => row.amount)).toEqual([0, 0.01, 0.01])
  })

  it('拒绝无权重、不可表示的分摊单价、无效总价及切换后空白的活动分类', () => {
    for (const value of ['0', '-5', '1.234', '', '1000000000001']) expect(validateSheet(project(value), text).input).toBeNull()
    expect(validateSheet({ ...project('1'), lines: [{ ...line, costPrice: '0' }] }, text).pricingErrors.total).toBeTruthy()
    expect(validateSheet({ ...project('100000000'), lines: [{ ...line, quantity: '0.1' }] }, text).input).toBeNull()
    expect(validateSheet(subtotal('', '20', '6'), text).input).toBeNull()
    const report = validateSheet(mixed, text)
    const changed = switchPricing(mixed, report, 'categoryTotal')
    expect(changed.pricing).toEqual(subtotal('2', '1', '1').pricing)
    expect(switchPricing(mixed, report, 'total').pricing).toEqual(project('4').pricing)
    expect(sameDraft(mixed, changed)).toBe(false)
  })

  it('三种报价方式下修改原厂折扣率均不改变采购、销售或毛利，清空仍阻止保存', () => {
    for (const source of [mixed, subtotal('2', '1', '1'), project('10')]) {
      const calc = validateSheet(source, text)
      const adjusted = validateSheet({ ...source, pricing: { ...source.pricing, rates: { ...rates, gateway: '0.001' } } }, text)
      expect(adjusted.input?.pricing.rates.gateway).toBe(0.001)
      expect(adjusted.input?.lines).toEqual(calc.input?.lines)
      expect(adjusted.breakdown).toEqual(calc.breakdown)
      expect(adjusted.profit).toEqual(calc.profit)
      const blank = validateSheet({ ...source, pricing: { ...source.pricing, rates: { ...rates, gateway: '' } } }, text)
      expect(blank.input).toBeNull()
      expect(blank.rateErrors.gateway).toBeTruthy()
      expect(blank.breakdown).toEqual(calc.breakdown)
      const removed = replaceProducts({ ...source, pricing: { ...source.pricing, rates: { ...rates, gateway: '' } } }, [source.lines[1]])
      expect(removed.pricing.rates.gateway).toBe('')
    }
  })
})

describe('报价编制', () => {
  it('新增和清空的单价不得转换为零；显式零价行可与非零行一起保存', () => {
    expect(draftFromSheet(quote).lines).toEqual([])
    for (const price of ['', '  ']) {
      const report = validateSheet({ ...draft, lines: [line, { ...line, key: 2, unitPrice: price }] }, text)
      expect(report.rows[1].errors.unitPrice).toContain('请填写销售单价')
      expect(check({ costPrice: price })).toMatchObject({ costTotal: null, input: null })
      expect(report.rows[1].amount).toBeNull()
      expect(report.total).toBeNull()
      expect(report.input).toBeNull()
    }
    const free = { ...line, key: 2, unitPrice: '0' }
    const report = validateSheet({ ...draft, lines: [line, free] }, text)
    expect(report.input?.lines[1]).toMatchObject({ name: free.name, specification: '', unit: free.unit, quantity: 1, unitPrice: 0 })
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
    expect(check({ quantity: '10000.001', costPrice: '100000000' }).input).toBeNull()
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

  it('报价按当前输入依次指出物料行、折扣和合同链缺项，修正后不保留旧提示', () => {
    const issue = (values: Partial<BidDraft>) => {
      const next = { ...draft, ...values }
      return firstBidIssue(next, validateSheet(next, text), text)
    }
    const pricing = { ...draft.pricing, rates: { ...draft.pricing.rates, service: '' } }
    const partners = [{ channelId: 'a', name: '甲', amount: '2', roles: [] }]
    expect(issue({ lines: [] })).toContain('物料')
    expect(issue({ lines: [line, { ...line, key: 2, unitPrice: '' }], pricing, partners })).toContain('第 2 行销售单价')
    expect(issue({ pricing, partners })).toContain('服务原厂折扣率')
    expect(issue({ partners })).toContain('第 1 家渠道：请选择角色分工')
    expect(issue({})).toBeNull()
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
const withoutSubmitter: ProjectQuote = { ...approved, kind: 'simple', total: 120, submittedBy: null, submittedByName: '', steps: [first] }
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

  it('引导采购未就绪且没有历史阶段时，仍可提交、处理审批和撤回', () => {
    const procurement = { ...project, stageReady: false, content: { ...project.content, stages: {} } }
    expect(selectBid(procurement, owner, quote.id)).toMatchObject({ canEdit: true, canCopy: true, canCreate: true, canSubmit: true })
    const pending = { ...procurement, content: { ...procurement.content, quotes: [current] } }
    expect(selectBid(pending, reviewer, current.id).decisionStep).toBe(1)
    expect(selectBid(pending, owner, current.id).canWithdraw).toBe(true)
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

  it('审批中原提交人、新负责人或管理员可撤，已记录提交人的通过单仅原提交人可撤，非引导采购均不能撤', () => {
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

  it('路线允许一至十级，仍拒绝重复和不可用审批人', () => {
    const steps = Array.from({ length: 11 }, (_, i) => ({ label: `审核 ${i}`, userId: String(i) }))
    const actor = { ...owner, users: steps.map(step => ({ id: step.userId, name: step.label })) }
    for (const count of [1, 10]) expect(submissionIssue({ steps: steps.slice(0, count) }, actor, text)).toBeNull()
    for (const count of [0, 11]) expect(submissionIssue({ steps: steps.slice(0, count) }, actor, text)).toContain('1 至 10 级')
    expect(submissionIssue({ steps: [first] }, actor, text)).toContain('第 1 级审批人不可用')
    expect(submissionIssue({ steps: [first, first] }, actor, text)).toContain('第 2 级审批人重复')
  })

  it('提交按路线、审批按快照分别检查自审授权，不能跳级或越权', () => {
    const actor = { ...reviewer, users: current.steps.map(step => ({ id: step.userId, name: step.userName })) }
    const own = { ...current, submittedBy: actor.userId }
    for (const allowSelfApproval of [undefined, false, true]) {
      const route = { steps: own.steps, allowSelfApproval }
      const bid = { ...own, allowSelfApproval }
      expect(submissionIssue(route, actor, text) === null).toBe(allowSelfApproval === true)
      expect(selectBid(withQuotes(bid), actor, bid.id).decisionStep).toBe(allowSelfApproval ? 1 : null)
      const denied = { ...actor, canApprove: false }
      expect(submissionIssue(route, denied, text)).toContain('第 2 级审批人')
      expect(selectBid(withQuotes(bid), denied, bid.id).decisionStep).toBeNull()
    }
    const later: ProjectQuote = { ...own, allowSelfApproval: true, steps: [{ ...first, status: 'pending' }, { ...own.steps[1], status: 'waiting' }] }
    expect(selectBid(withQuotes(later), actor, own.id).decisionStep).toBeNull()
  })

  it('未记录提交人的已通过报价仅限实际批准人兼项目负责人或管理员在引导采购阶段撤回', () => {
    const bid = withoutSubmitter
    const bids = withQuotes(bid, quote)
    const approver = { ...reviewer, userId: first.userId }
    const managed = { ...bids, ownerId: approver.userId }
    const approvingAdmin = { ...approver, isAdmin: true }
    expect(selectBid(managed, { ...approver, canApprove: false }, bid.id)).toMatchObject({ canWithdraw: true, decisionStep: null })
    expect(selectBid(bids, approvingAdmin, bid.id).canWithdraw).toBe(true)
    for (const actor of [owner, admin, approver]) expect(selectBid(bids, actor, bid.id).canWithdraw).toBe(false)
    expect(selectBid(bids, owner, bid.id).canCopy).toBe(true)
    expect(selectBid(bids, owner, quote.id).canSubmit).toBe(false)
    for (const stage of [3, 5, 6]) expect(selectBid({ ...bids, stage }, approvingAdmin, bid.id).canWithdraw).toBe(false)
    expect(selectBid({ ...bids, stage: 7, result: 'won' }, approvingAdmin, bid.id)).toMatchObject(readOnly)
  })

  it('批准人有管理权也不能代替已有提交人撤回，缺少唯一已决定的通过节点时不授予撤回权', () => {
    const actor = { ...admin, userId: first.userId }
    for (const change of [
      { submittedBy: owner.userId }, { submittedBy: '' }, { steps: [] }, { steps: approved.steps },
      { steps: [{ ...first, decidedAt: null }] }, { steps: [{ ...first, status: 'rejected' as const }] },
      { status: 'withdrawn' as const },
    ]) {
      const bid = { ...withoutSubmitter, ...change }
      expect(selectBid(withQuotes(bid), actor, bid.id).canWithdraw).toBe(false)
    }
  })

  it('唯一逐级通过的简易单按有效整单金额生效，标准单仍需明细', () => {
    const bid: ProjectQuote = { ...approved, kind: 'simple', total: 12.34, costTotal: 0, steps: [first] }
    expect(projectQuotes([bid, another]).approved).toBe(bid)
    expect(projectQuotes([bid, current]).approved).toBeUndefined()
    for (const invalid of [{ kind: 'standard' as const }, { total: 0 }, { costTotal: -1 }, { costTotal: 0.001 }, { steps: [] },
      { withdrawnAt: 1 }, { steps: current.steps }, { steps: Array(11).fill(first) }]) {
      expect(projectQuotes([{ ...bid, ...invalid }]).approved).toBeUndefined()
    }
  })

  it('通过可以不填意见，驳回要求非空白意见，原文最多 2000 字', () => {
    expect(opinionError('', true, text)).toBeUndefined()
    expect(opinionError(' \n\t', false, text)).toBeTruthy()
    expect(opinionError('改'.repeat(2000), false, text)).toBeUndefined()
    expect(opinionError('改'.repeat(2001), true, text)).toBeTruthy()
  })
})
