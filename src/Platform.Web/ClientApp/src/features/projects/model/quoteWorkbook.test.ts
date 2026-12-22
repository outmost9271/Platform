import { describe, expect, it } from 'vitest'
import { utils, write, type WorkSheet } from 'xlsx'
import { validateSheet } from './bidDraft'
import { parseQuoteWorkbook } from './quoteWorkbook'

const text = (zh: string) => zh
const header = ['序号', '产品名称', '产品型号', '开票名称', '物料说明', '购买数量', '自带数量', '单位', '增值税税率',
  '含税单价(元)', '分项含税总价(元)', '产品含税总价(元)']
const product = ['1-1', '网关', 'G-001', '网关硬件', '参数一\n参数二', 2, '-', '台', '13%']

function workbook(...sheets: WorkSheet[]) {
  const book = utils.book_new()
  sheets.forEach((sheet, i) => utils.book_append_sheet(book, sheet, `分表${i + 1}`))
  // Inline BIFF labels truncate at 255 characters. Use the shared string table for long descriptions.
  return new Uint8Array(write(book, { type: 'array', bookType: 'xls', bookSST: true }))
}

describe('导入产品报价单', () => {
  it('真实二进制工作簿按分项展开合并产品，保留多行说明和税率，不以合计或自带数量代替单价和购买数量', () => {
    const sheet = utils.aoa_to_sheet([
      header, product,
      ['1-2', null, null, '系统软件', '授权', 2, 1, '套', '13%'],
      ['1-3', null, null, '线路软件', '', 6, '-', '套', '13%'],
      ['1-4', null, null, '网卡', '', 2, '-', '个', '13%'],
      ['1-5', null, null, '网络服务费', '售后', 5, '-', '年', { t: 'n', v: 0.06, z: '0%' }],
    ])
    sheet['!merges'] = ['B2:B6', 'C2:C6', 'L2:L6'].map(range => utils.decode_range(range))
    sheet.L2 = { t: 'n', v: 30000 }
    sheet['!ref'] = 'A1:L122'
    const data = parseQuoteWorkbook(workbook(utils.aoa_to_sheet([['封面']]), sheet), text)
    expect(data).toMatchObject({ sheetName: '分表2', missingPrices: 5, total: null })
    expect(data.lines.map(line => line.quantity)).toEqual(['2', '2', '6', '2', '5'])
    expect(data.lines.map(line => line.unit)).toEqual(['台', '套', '套', '个', '年'])
    for (const [key, line] of data.lines.entries()) {
      expect(line).toMatchObject({ key, name: '网关', unitPrice: '' })
      expect(line.specification).toContain('G-001')
      expect(line.specification).toContain(`1-${key + 1}`)
    }
    expect(data.lines[0].specification).toContain('参数一\n参数二')
    expect(data.lines[1].specification).toContain('自带数量：1')
    expect(data.lines[4].specification).toContain('网络服务费')
    expect(data.lines[4].specification).toContain('6%')
    expect(validateSheet({ lines: data.lines, note: '' }, text).input).toBeNull()
    const priced = data.lines.map(line => ({ ...line, unitPrice: '1.23' }))
    expect(validateSheet({ lines: priced, note: '' }, text).total).toBe(20.91)
  })

  it('区分零价和空白，按购买数量和含税单价重算，不叠加来源表两级总价', () => {
    const sheet = utils.aoa_to_sheet([header.map(value => value.replace('(元)', ' （元）')),
      [...product, '￥1,000.20', 2000.4, 2000.4], [], [...product, 0], [...product, 0.01]])
    const result = parseQuoteWorkbook(workbook(sheet), text)
    expect(result.lines.map(line => line.unitPrice)).toEqual(['1000.20', '0', '0.01'])
    expect(result).toMatchObject({ missingPrices: 0, total: 2000.42 })
  })

  it('错误定位到原表行，不跨合并范围填充，也不按显示格式舍入非法价格', () => {
    const sheet = utils.aoa_to_sheet([header, product, [], [...product, { t: 'n', v: 1.234, z: '0.00' }]])
    expect(() => parseQuoteWorkbook(workbook(sheet), text)).toThrow('第 4 行含税单价')
    delete sheet.J4
    delete sheet.B4
    expect(() => parseQuoteWorkbook(workbook(sheet), text)).toThrow('第 4 行产品名称')
    sheet.B4 = { t: 's', v: '设备' }
    sheet.F4 = { t: 'n', v: 0 }
    expect(() => parseQuoteWorkbook(workbook(sheet), text)).toThrow('第 4 行购买数量')
  })

  it('错误格式、表头、多个匹配表、空表、超长规格及超行数均整单拒绝', () => {
    const sheet = utils.aoa_to_sheet([header, product])
    for (const source of [new TextEncoder().encode(header.join(',')), workbook(utils.aoa_to_sheet([header.slice(1), product])),
      workbook(sheet, sheet), workbook(utils.aoa_to_sheet([header])), workbook(utils.aoa_to_sheet([header, [...product.slice(0, 4), '长'.repeat(1001), ...product.slice(5)]])),
      workbook(utils.aoa_to_sheet([header, ...Array(101).fill(product)]))]) {
      expect(() => parseQuoteWorkbook(source, text)).toThrow()
    }
  })
})
