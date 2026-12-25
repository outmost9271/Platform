import { describe, expect, it } from 'vitest'
import { utils, write, type WorkSheet } from 'xlsx'
import { parseQuoteWorkbook } from './quoteWorkbook'

const text = (zh: string) => zh
const header = ['项目', '名称', '产品说明', '数量', '单位', '单价（元）', '小计（元）', '适用税率（%）', '备注']
const group = ['1', '虚构星球演示套装']
const item = ['1.1', '演示球体', '哑光\n蓝色', '2', '件', 12.34, 24.68, '13%', '随附收纳盒']

function workbook(...sheets: WorkSheet[]) {
  const book = utils.book_new()
  sheets.forEach((sheet, i) => utils.book_append_sheet(book, sheet, `分表${i + 1}`))
  return new Uint8Array(write(book, { type: 'array', bookType: 'xlsx', compression: true }))
}

function parse(...rows: unknown[][]) {
  return parseQuoteWorkbook(workbook(utils.aoa_to_sheet([header, ...rows])), text)
}

describe('导入合同清单', () => {
  it('按九列模板保留同名产品组和重复说明，组内归并前后服务及备注，忽略末尾合并汇总公式', () => {
    const sheet = utils.aoa_to_sheet([
      header, group, item,
      ['1.2', '提供一次演示', null, null, null, null, null, null, '提前预约'],
      ['1.3', '备用支架', null, '3', '件', 0, 0, '13%'],
      ['1.4', '提供一次演示'],
      ['2', group[1], null, null, null, null, null, null, '第二组备注'],
      ['2.1', '组装指南另附'],
      ['2.2', '外观定制', null, null, null, 12.3, 36.9, '6%'],
      ['2.3', '演示服务', null, null, null, 0.03, 0.03, '6%'],
      [{ t: 's', f: '"合计："&SUM(G3:G10)', v: '无效缓存' }],
      [{ t: 's', f: '"汇总："&G3', v: '另一条缓存' }],
    ])
    sheet['!merges'] = ['B2:H2', 'B4:E4', 'B6:E6', 'B7:H7', 'B8:E8', 'B9:E9', 'B10:E10', 'A11:H11', 'A12:H12']
      .map(range => utils.decode_range(range))
    const data = parseQuoteWorkbook(workbook(utils.aoa_to_sheet([['封面']]), sheet), text)
    expect(data).toMatchObject({ sheetName: '分表2', groupCount: 2, noteCount: 4, total: 61.61 })
    expect(data.lines.map(line => line.groupKey)).toEqual([1, 1, 2, 2])
    expect(data.lines.map(line => line.key)).toEqual([0, 1, 2, 3])
    expect(data.lines.every(line => line.product === group[1])).toBe(true)
    expect(data.lines.map(line => line.unitPrice)).toEqual(['', '', '', ''])
    expect(data.lines[0]).toEqual({ key: 0, groupKey: 1, product: group[1], category: '', name: '演示球体', specification: '哑光\n蓝色',
      quantity: '2', unit: '件', costPrice: '12.34', unitPrice: '', taxRate: '13%',
      remark: '随附收纳盒\n1.2 提供一次演示\n提前预约\n1.4 提供一次演示' })
    expect(data.lines[1]).toMatchObject({ name: '备用支架', costPrice: '0.00', specification: '', remark: '' })
    expect(data.lines[2]).toMatchObject({ name: '外观定制', quantity: '3', unit: '项', costPrice: '12.30', taxRate: '6%',
      remark: '第二组备注\n2.1 组装指南另附' })
    expect(data.lines[3]).toMatchObject({ name: '演示服务', quantity: '1', unit: '项', remark: '' })
    expect([...data.inferredKeys]).toEqual([2, 3])
  })

  it('每组的全部物料都留空类别，不按产品名、物料名或税率推断', () => {
    const { lines } = parse(
      ['1', '网关产品'], item, ['1.2', '大云产品', '', 1, '套', 10, 10, '13%'],
      ['2', '网关产品'], ['2.1', '服务', '', 1, '年', 5, 5, '6%'],
    )
    expect(lines.map(({ groupKey, category }) => [groupKey, category])).toEqual([[1, ''], [1, ''], [2, '']])
  })

  it('清单单价只计入采购成本，逐行舍入到分，保留税率，不预填销售单价，也不生成原价', () => {
    const sheet = utils.aoa_to_sheet([
      header.map(value => value.replace('（元）', ' (元)')), group,
      ['1.1', '灯片', '', '1.005', '米', 1, 1.01, { t: 'n', v: 0.06, z: '0%' }],
      ['1.2', '装饰片', '', 0.5, '米', 0.01, 0.01],
      ['1.3', '包装', '', 2, '箱', '1,000.20', '2,000.40'],
    ])
    const data = parseQuoteWorkbook(workbook(sheet), text)
    expect(data.total).toBe(2001.42)
    expect(data.lines[0]).toMatchObject({ quantity: '1.005', taxRate: '6%' })
    expect(data.lines.map(line => line.costPrice)).toEqual(['1.00', '0.01', '1000.20'])
    for (const line of data.lines) {
      expect(line.unitPrice).toBe('')
      expect(line).not.toHaveProperty('listPrice')
    }
  })

  it('说明既不跨组也不截断；无计价物料、孤立说明和不符的项目编号均拒绝', () => {
    expect(() => parse()).toThrow('1 至 100')
    expect(() => parse(group)).toThrow('没有计价物料')
    expect(() => parse(group, item, ['2', '虚构组'], ['2.1', '只有说明'])).toThrow('第 4 行')
    expect(() => parse(['1.1', '没有组'])).toThrow('所属产品组')
    expect(() => parse(group, item, ['2.1', '错组说明'])).toThrow('所属产品组')
    expect(() => parse(group, item, ['1.2', '长'.repeat(1000)])).toThrow('合并')
    expect(() => parse(group, item, [], ['1.2', '名称', '', 2, '件'])).toThrow('第 5 行：采购单价')
    const notes = parse(['1', group[1], '组说明', null, null, null, null, null, '组备注'], item, ['1.2', '服务', '服务说明'])
    expect(notes.lines[0].remark).toBe('随附收纳盒\n组说明\n组备注\n1.2 服务\n服务说明')
    expect(notes.noteCount).toBe(2)
  })

  it('仅在数量和单位同时缺失且小计能精确反推时补齐，不能默认按一项计价', () => {
    const partial = ['1.1', '演示服务', null, null, null]
    expect(parse(group, [...partial, 10, 12.5]).lines[0]).toMatchObject({ quantity: '1.25', unit: '项' })
    for (const amounts of [[0, 0], [0, 5], [3, 0], [3, 10], [1, 1_000_001], [1, null], [null, 2]]) {
      expect(() => parse(group, [...partial, ...amounts])).toThrow('第 3 行')
    }
  })

  it('错误定位到原表行或单元格，不用显示值、缓存或部分有效行掩盖错误', () => {
    const invalid: [number, unknown, string][] = [
      [0, '', '项目编号'], [1, '', '名称'], [1, '物'.repeat(201), '物料名称'], [2, '长'.repeat(1001), '产品说明'],
      [3, null, '数量'], [3, -1, '数量'], [3, 0, '数量'], [3, 1.0001, '数量'], [3, 1_000_001, '数量'],
      [4, '', '单位'], [4, '件'.repeat(21), '单位'], [5, '', '采购单价'], [5, -1, '采购单价'], [5, '1,00', '采购单价'],
      [5, 100_000_001, '采购单价'], [5, { t: 'n', v: 12.341, z: '0.00' }, '采购单价'],
      [6, '', '采购小计'], [6, 24.679, '采购小计'], [6, 24.69, '采购小计与数量'], [7, '税'.repeat(21), '适用税率'],
      [8, '长'.repeat(1001), '备注'], [8, true, 'I5'], [6, { t: 'n', f: 'D5*F5', v: 24.68 }, 'G5 含公式'],
      [5, { t: 'n', f: '12.34', v: 12.34 }, 'F5 含公式'],
    ]
    for (const [column, value, message] of invalid) {
      const row: unknown[] = ['1.2', ...item.slice(1)]
      row[column] = value
      expect(() => parse(group, item, [], row)).toThrow(message)
    }
    expect(() => parse(['1', '长'.repeat(201)], item)).toThrow('产品组名称')
    expect(() => parse(group, ['1.1', '演示箱', '', 1_000_000, '个', 1_000_001, 1_000_001_000_000])).toThrow('采购合计')
  })

  it('只接受可读的九列清单，拒绝旧格式、错序、多余列和多张匹配表', () => {
    const sheet = utils.aoa_to_sheet([header, group, item])
    const legacy = new Uint8Array(write(utils.book_new(sheet, '旧格式'), { type: 'array', bookType: 'xls' }))
    for (const bytes of [legacy, new TextEncoder().encode(header.join(',')), new Uint8Array([80, 75, 3, 4]),
      workbook(utils.aoa_to_sheet([[...header].reverse(), group, item])), workbook(sheet, sheet),
      workbook(utils.aoa_to_sheet([[...header, '额外列'], group, item]))]) {
      expect(() => parseQuoteWorkbook(bytes, text)).toThrow()
    }
  })

  it('限制文件、原表范围和计价行数，100 条物料之外的组标题及说明不占名额', () => {
    expect(() => parseQuoteWorkbook(new Uint8Array(1024 * 1024 + 1), text)).toThrow('1 MB')
    const rows = Array.from({ length: 100 }, (_, i) => [`1.${i + 1}`, ...item.slice(1)])
    expect(parse(group, ...rows, ['1.101', '装配说明']).lines).toHaveLength(100)
    expect(() => parse(group, ...rows, ['1.101', ...item.slice(1)])).toThrow('100 条')
    const sheet = utils.aoa_to_sheet([header, group, item])
    sheet['!ref'] = 'A1:I501'
    sheet.A501 = { t: 's', v: '1.2' }
    expect(() => parseQuoteWorkbook(workbook(sheet), text)).toThrow('500 行')
  })
})
