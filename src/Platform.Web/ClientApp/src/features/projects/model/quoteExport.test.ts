import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { read, utils, write } from 'xlsx'
import type { ProjectQuote } from '../api/projectApi'
import { draftFromSheet, validateSheet } from './bidDraft'
import { exportQuoteWorkbook, templateUrl } from './exportQuoteWorkbook'
import { applyContractLayout, capitalAmount, columnWidths, externalQuote, quoteFilename, quoteHeadings, type ExternalQuote } from './quoteExport'
import { defaultPricing, replaceProducts } from './quotePricing'
import { parseQuoteWorkbook } from './quoteWorkbook'

const text = (zh: string) => zh
const template = readFileSync(templateUrl)
const quote: ProjectQuote = {
  id: 'internal-id', code: 'BJ0001', status: 'draft', note: '内部配置说明', customerName: '终端客户', projectName: '项目名称',
  total: 10, costTotal: 7.41, companyRoles: ['售前支持'], winningTier: 2,
  pricing: { mode: 'total', gateway: 0, cloud: 0, service: 0, total: 10, rates: { gateway: 0.471, cloud: 1, service: 1 } },
  lines: [{ groupKey: 7, product: '网关 & 设备', name: '=1+2', specification: '机架式 <A>\n含电源', category: 'gateway',
    quantity: 3, unit: '台', costPrice: 2.47, unitPrice: 3.33, amount: 10, taxRate: '13%', remark: '内部备注' }],
  partners: [{ channelId: 'first', name: '首层名称', amount: 15.67, roles: ['过单垫资'] },
    { channelId: 'last', name: '末层单位', amount: 18.29, roles: ['中标投标'] }],
  submittedBy: null, submittedByName: '', submittedAt: null, withdrawnBy: null, withdrawnByName: '', withdrawnAt: null,
  approvalRouteId: null, approvalRouteName: '内部审批路线', steps: [],
}

function workbook(data: ExternalQuote) {
  const result = read(exportQuoteWorkbook(data, template), { type: 'array', cellFormula: true, cellStyles: true })
  expect(result.SheetNames).toEqual(['合同模板清单导出'])
  return result.Sheets['合同模板清单导出']
}

function imported() {
  const sheet = utils.aoa_to_sheet([quoteHeadings, ['2', '设备组'], ['2.1', '设备', '原始规格', '3', '台', 80, 240, '13%', '交付备注'],
    ['2.2', '三年维保'], ['2.3', '运维服务', '', '', '', 10, 30, '6%'], ['2.4', '远程技术支持'],
    [{ t: 's', f: '"不使用导入的公式"', v: '原采购合计' }]])
  sheet['!merges'] = ['B2:H2', 'B4:E4', 'B5:E5', 'B6:E6', 'A7:H7'].map(ref => utils.decode_range(ref))
  sheet['!rows'] = [{}, {}, { hpt: 60 }, { hpt: 30 }, {}, { hpt: 30 }]
  const data = parseQuoteWorkbook(new Uint8Array(write(utils.book_new(sheet, '合同模板清单导出'), { bookType: 'xlsx', type: 'array' })), text)
  const draft = { ...draftFromSheet(quote), pricing: defaultPricing(), contractRows: data.contractRows,
    lines: data.lines.map((line, i) => ({ ...line, category: 'gateway' as const, unitPrice: i ? '25' : '100' })) }
  return draft
}

describe('按合同产品清单原版式导出', () => {
  it('只替换计价行的单价和小计，保存并重新打开后原编号、合并、行高、备注和说明行均不变', () => {
    const draft = imported()
    const report = validateSheet(draft, text)
    expect(report.input?.contractRows).toEqual(draft.contractRows)
    expect(draft.lines[0].remark).toContain('2.2 三年维保')
    const saved = { ...quote, ...report.input!, partners: quote.partners, total: report.total! }
    const output = externalQuote(saved)!
    expect(output).toEqual(externalQuote(quote, validateSheet(draftFromSheet(saved), text)))
    expect(quoteFilename).toBe('05_合同产品清单.xlsx')
    const sheet = workbook(output)
    expect(sheet['!ref']).toBe('A1:I8')
    expect(sheet['!cols']?.map(col => col.width)).toEqual(columnWidths)
    expect(columnWidths).toEqual([8, 34, 34, 12, 12, 16, 16, 16, 45])
    expect(sheet['!rows']?.[2].hpt).toBe(60)
    expect(sheet['!rows']?.[3].hpt).toBe(30)
    expect(sheet['!merges']?.map(merge => utils.encode_range(merge))).toEqual(['B2:H2', 'B4:E4', 'B5:E5', 'B6:E6', 'A7:H7', 'A8:H8'])
    expect(utils.sheet_to_json(sheet, { header: 1 }).slice(0, 6)).toEqual([
      quoteHeadings, ['2', '设备组', '', '', '', '', '', '', ''], ['2.1', '设备', '原始规格', '3', '台', 100, 300, '13%', '交付备注'],
      ['2.2', '三年维保', '', '', '', '', '', '', ''], ['2.3', '运维服务', '', '', '', 25, 75, '6%', ''],
      ['2.4', '远程技术支持', '', '', '', '', '', '', ''],
    ])
    expect(sheet.A7.f).toContain('SUMPRODUCT(SUM(G3+G5))')
    expect(sheet.A8.f).toBe('CONCATENATE("小写合计： ￥",TEXT(SUM(G3+G5),"#,##0.00"))')
    expect(sheet.A7.v).toBe('总价：叁佰柒拾伍圆整')
    expect(sheet.A8.v).toBe('小写合计： ￥375.00')
    expect(parseQuoteWorkbook(new Uint8Array(exportQuoteWorkbook(output, template)), text).total).toBe(375)
  })

  it('旧单只恢复原表的非价格内容，保留销售价、服务说明、备注和合并区域，不接受顺序或数量不匹配的清单', () => {
    const draft = imported()
    const report = validateSheet(draft, text)
    const saved = { ...quote, lines: report.input!.lines, total: report.total! }
    const legacy = externalQuote(saved)!
    const original = externalQuote({ ...saved, contractRows: draft.contractRows })!
    const source = parseQuoteWorkbook(new Uint8Array(exportQuoteWorkbook(original, template)), text)
    source.lines[0].costPrice = '0.01'
    expect(legacy.hasLayout).toBe(false)
    expect(original.hasLayout).toBe(true)
    const restored = applyContractLayout(legacy, source)!
    expect(restored).toEqual(original)
    expect(exportQuoteWorkbook(restored, template)).toEqual(exportQuoteWorkbook(original, template))
    expect(legacy.rows).toHaveLength(3)
    expect(applyContractLayout(legacy, { ...source, lines: source.lines.toReversed() })).toBeNull()
    for (const patch of [{ product: '另一组' }, { quantity: '5' }, { unit: '项' }, { taxRate: '6%' }, { specification: '其他规格' }]) {
      const lines = source.lines.with(0, { ...source.lines[0], ...patch })
      expect(applyContractLayout(legacy, { ...source, lines })).toBeNull()
    }
  })

  it('只改销售单价不丢版式，手动增删物料后不沿用错位行号', () => {
    const draft = imported()
    const repriced = replaceProducts(draft, draft.lines.with(0, { ...draft.lines[0], unitPrice: '120' }))
    expect(repriced.contractRows).toEqual(draft.contractRows)
    const sheet = workbook(externalQuote(quote, validateSheet(repriced, text))!)
    expect(sheet.F3.v).toBe(120)
    expect(sheet.G3.v).toBe(360)
    expect(sheet.A8.v).toBe('小写合计： ￥435.00')
    expect(replaceProducts(draft, draft.lines.slice(1)).contractRows).toBeUndefined()
  })

  it('手录报价也只导出九列，不带客户抬头或内部信息；以分摊小计为准，用户文本不成为公式', () => {
    const sheet = workbook(externalQuote(quote)!)
    expect(sheet.B2.v).toBe('网关 & 设备')
    expect(sheet.B3).toMatchObject({ t: 's', v: '=1+2' })
    expect(sheet.B3.f).toBeUndefined()
    expect(sheet.C3.v).toBe('机架式 <A>\n含电源')
    expect(sheet.F3).toMatchObject({ t: 'n', v: 3.33 })
    expect(sheet.G3).toMatchObject({ t: 'n', v: 10, w: '10.00' })
    expect(sheet.A5.v).toBe('小写合计： ￥10.00')
    expect(JSON.stringify(utils.sheet_to_json(sheet, { header: 1 }))).not.toMatch(/内部|报价单号|项目名称|终端客户|采购|毛利|折扣|过单垫资|中标|末层单位|首层名称|2\.47|7\.41|15\.67|18\.29|0\.471/)
    expect(externalQuote({ ...quote, lines: [] })).toBeNull()
    expect(externalQuote({ ...quote, total: 9.99 })).toBeNull()
  })

  it('合计缓存保留角分、跨节零和大额金额', () => {
    expect(capitalAmount(0.08)).toBe('零圆捌分')
    expect(capitalAmount(100050.07)).toBe('壹拾万零伍拾圆零柒分')
    expect(capitalAmount(100000001.3)).toBe('壹亿零壹圆叁角整')
    expect(capitalAmount(1_000_000_000_000)).toBe('壹万亿圆整')
  })
})
