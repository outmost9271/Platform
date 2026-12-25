import { describe, expect, it } from 'vitest'
import { read, utils } from 'xlsx'
import type { ProjectQuote } from '../api/projectApi'
import { draftFromSheet, validateSheet } from './bidDraft'
import { exportQuoteWorkbook } from './exportQuoteWorkbook'
import { externalQuote, quoteFilename, type ExternalQuote } from './quoteExport'

const text = (zh: string) => zh
const project = { name: '出口防火墙 / 改造', customerName: '用户单位' }
const channels = { canRead: true, available: [{ id: 'first', fullName: '首层新名称' }] }
const quote: ProjectQuote = {
  id: 'internal-id', code: 'BJ0001', status: 'draft', note: '内部配置说明', customerName: '', projectName: '',
  total: 10, costTotal: 7.41, companyRoles: ['售前支持'], winningTier: 2,
  pricing: { mode: 'total', gateway: 0, cloud: 0, service: 0, total: 10, rates: { gateway: 0.471, cloud: 1, service: 1 } },
  lines: [{ groupKey: 7, product: '网关 & 设备', name: '=1+2', specification: '机架式 <A>\n含电源', category: 'gateway',
    quantity: 3, unit: '台', costPrice: 2.47, unitPrice: 3.33, amount: 10, taxRate: '13%', remark: '内部备注' }],
  partners: [{ channelId: 'first', name: '首层原名称', amount: 15.67, roles: ['过单垫资'] },
    { channelId: 'last', name: '末层单位', amount: 18.29, roles: ['中标投标'] }],
  submittedBy: null, submittedByName: '', submittedAt: null, withdrawnBy: null, withdrawnByName: '', withdrawnAt: null,
  approvalRouteId: null, approvalRouteName: '内部审批路线', steps: [],
}

function workbook(data: ExternalQuote) {
  const result = read(exportQuoteWorkbook(data, text), { type: 'array', cellFormula: true, cellStyles: true })
  expect(result.SheetNames).toEqual(['报价单'])
  return result.Sheets['报价单']
}

describe('对外报价导出', () => {
  it('有多层渠道时给首家渠道报我司含税价，不用渠道转售价，不以显示单价回乘或重复加税', () => {
    const report = validateSheet(draftFromSheet(quote), text)
    const data = externalQuote(project, quote, channels, report)!
    expect(data.recipient).toBe('首层新名称')
    expect(data.groups[0].items[0]).toEqual({ number: '1.1', name: '=1+2', specification: '机架式 <A>\n含电源',
      quantity: 3, unit: '台', unitPrice: 3.33, amount: 10, taxRate: '13%' })
    const sheet = workbook(data)
    expect(sheet.C3.v).toBe('首层新名称')
    expect(sheet.A5.v).toBe('1. 网关 & 设备')
    expect(sheet.B6).toMatchObject({ t: 's', v: '=1+2' })
    expect(sheet.C6.v).toBe('机架式 <A>\n含电源')
    expect(sheet.G6).toMatchObject({ t: 'n', v: 3.33 })
    expect(sheet.H6).toMatchObject({ t: 'n', v: 10, w: '10.00' })
    expect(sheet.H7.v).toBe(10)
    const content = JSON.stringify(utils.sheet_to_json(sheet, { header: 1 }))
    expect(content).not.toMatch(/内部|internal-id|采购|毛利|折扣|过单垫资|中标|末层单位|首层原名称|用户单位|2\.47|7\.41|15\.67|18\.29|0\.471/)
    for (const [key, cell] of Object.entries(sheet)) {
      if (!key.startsWith('!')) expect(cell).not.toHaveProperty('f')
    }
  })

  it('直签使用客户名称，修改中的单据按当前分类报价导出，不改变已保存内容', () => {
    const direct = { ...quote, partners: [], winningTier: 0 }
    const draft = draftFromSheet(direct)
    const report = validateSheet({ ...draft, pricing: { ...draft.pricing, mode: 'categoryTotal', gateway: '12.35', total: '0' } }, text)
    const data = externalQuote(project, direct, channels, report)!
    expect(data.recipient).toBe(project.customerName)
    expect(data.total).toBe(12.35)
    expect(workbook(data).H6.v).toBe(12.35)
    expect(direct.total).toBe(10)
    expect(quoteFilename(data, text)).toBe('报价单-出口防火墙 _ 改造-BJ0001.xlsx')
  })

  it('已提交报价沿用快照，渠道身份隐藏时不使用终端客户替代', () => {
    const saved = { ...quote, status: 'approved' as const, customerName: '原客户', projectName: '原项目' }
    expect(externalQuote(project, saved, channels)).toMatchObject({ project: '原项目', recipient: '首层原名称' })
    const edited = validateSheet({ ...draftFromSheet(quote), lines: [] }, text)
    expect(externalQuote(project, saved, channels, edited)?.total).toBe(10)
    expect(externalQuote(project, { ...saved, partners: [] }, channels)?.recipient).toBe('原客户')
    const masked = externalQuote(project, saved, { canRead: false })!
    expect(masked.recipient).toBeNull()
    expect(JSON.stringify(workbook(masked))).not.toMatch(/原客户|终端客户|首层原名称|末层单位/)
  })

  it('保留同名产品的独立分组、零价行和小数数量，缺失明细或合计不符时不能导出', () => {
    const free = { ...quote.lines[0], groupKey: 8, quantity: 0.125, costPrice: 0, unitPrice: 0, amount: 0 }
    const data = externalQuote(project, { ...quote, lines: [...quote.lines, free] }, channels)!
    const sheet = workbook(data)
    expect(sheet.A7.v).toBe('2. 网关 & 设备')
    expect(sheet.D8.v).toBe(0.125)
    expect(sheet.H8.v).toBe(0)
    expect(sheet.H9.v).toBe(10)
    expect(externalQuote(project, { ...quote, lines: [] }, channels)).toBeNull()
    expect(externalQuote(project, { ...quote, total: 9.99 }, channels)).toBeNull()
    const invalid = validateSheet({ ...draftFromSheet(quote), lines: [] }, text)
    expect(externalQuote(project, quote, channels, invalid)).toBeNull()
  })
})
