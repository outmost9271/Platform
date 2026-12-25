import { read, utils, type CellObject, type WorkBook, type WorkSheet } from 'xlsx'
import type { BidLine } from './bidDraft'
import type { ContractRow } from '../api/projectApi'

type Text = (zh: string, en: string) => string
const headers = ['项目', '名称', '产品说明', '数量', '单位', '单价(元)', '小计(元)', '适用税率(%)', '备注']
const maxRows = 500
const maxTotalCents = 100_000_000_000_000n

// SheetJS also accepts other ZIP formats. Check the package and its declared unpacked size before reading it.
function isWorkbook(bytes: Uint8Array) {
  const zip = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (zip.getUint32(0, true) !== 0x04034b50) return false
  let end = bytes.length - 22
  while (end >= 0 && zip.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0 || end + 22 + zip.getUint16(end + 20, true) !== bytes.length) return false
  const count = zip.getUint16(end + 10, true)
  let offset = zip.getUint32(end + 16, true)
  let size = 0
  let workbook = false
  const decoder = new TextDecoder()
  for (let index = 0; index < count; index++) {
    if (zip.getUint32(offset, true) !== 0x02014b50) return false
    size += zip.getUint32(offset + 24, true)
    if (size > 8 * 1024 * 1024) return false
    const length = zip.getUint16(offset + 28, true)
    const path = decoder.decode(bytes.subarray(offset + 46, offset + 46 + length))
    if (path === 'xl/workbook.xml') workbook = true
    if (path.toLowerCase() === 'xl/vbaproject.bin') return false
    offset += 46 + length + zip.getUint16(offset + 30, true) + zip.getUint16(offset + 32, true)
  }
  return workbook && offset === end
}

function readSheet(bytes: Uint8Array, text: Text) {
  if (bytes.byteLength > 1024 * 1024) throw new Error(text('合同清单不能超过 1 MB。', 'The contract list must not exceed 1 MB.'))
  let book: WorkBook
  try {
    if (!isWorkbook(bytes)) throw new Error()
    // Keep formula markers to reject calculated inputs, including cells with cached results. Never evaluate them.
    book = read(bytes, { type: 'array', cellHTML: false, cellDates: true, cellFormula: true, cellStyles: true, sheetStubs: true, sheetRows: maxRows + 1 })
  } catch {
    throw new Error(text('无法读取合同清单，请选择未加密的 .xlsx 文件（解压后不超过 8 MB）。',
      'Choose a readable, unencrypted .xlsx contract list (up to 8 MB unpacked).'))
  }
  const matches = book.SheetNames.filter((name, index) => {
    const sheet = book.Sheets[name]
    return sheet && !book.Workbook?.Sheets?.[index]?.Hidden && headers.every((header, column) => {
      const cell: CellObject | undefined = sheet[utils.encode_col(column) + '1']
      return cell?.t === 's' && cell.f === undefined && cell.F === undefined &&
        String(cell.v).normalize('NFKC').replace(/\s/g, '') === header
    })
  })
  if (!matches.length) throw new Error(text('未找到合同清单，请核对首行从「项目」到「备注」的 9 列及顺序。',
    'Expected the nine contract list columns in order in the first row.'))
  if (matches.length > 1) throw new Error(text('发现多张合同清单，请只保留一张再导入。', 'Keep only one contract list before importing.'))
  const sheetName = matches[0]
  const sheet = book.Sheets[sheetName]
  const range = sheet['!fullref'] ?? sheet['!ref']
  let lastRow = range ? utils.decode_range(range).e.r + 1 : 1
  for (const address of Object.keys(sheet)) {
    if (address.startsWith('!')) continue
    const cell: CellObject = sheet[address]
    if (cell.f === undefined && cell.F === undefined && !String(cell.v ?? '').trim()) continue
    const { r, c } = utils.decode_cell(address)
    if (c >= headers.length) throw new Error(text('合同清单只允许「项目」到「备注」9 列。', 'Only the nine contract list columns are allowed.'))
    lastRow = Math.max(lastRow, r + 1)
  }
  if (lastRow > maxRows) throw new Error(text(`合同清单含表头及说明最多 ${maxRows} 行。`,
    `Use at most ${maxRows} rows including the header and notes.`))
  return { sheetName, sheet, lastRow }
}

function field(sheet: WorkSheet, address: string, text: Text) {
  const cell: CellObject | undefined = sheet[address]
  if (!cell) return ''
  if (cell.f !== undefined || cell.F !== undefined) {
    throw new Error(text(`${address} 含公式，请改用固定值。`, `Replace the formula in ${address} with a fixed value.`))
  }
  if (cell.t === 'z') return ''
  if (cell.t !== 'n' && cell.t !== 's') throw new Error(text(`${address} 须为文本或数字。`, `Expected text or a number in ${address}.`))
  // Use the original number for amounts and quantities, not a rounded display string.
  if (address.startsWith('H') && cell.t === 'n' && cell.w?.includes('%')) return cell.w.trim()
  return String(cell.v ?? '')
}

function scaled(value: string, places: number) {
  if (value.length > 32 || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value)) return null
  const [whole, fraction = ''] = value.replaceAll(',', '').split('.')
  return fraction.length > places ? null : BigInt(whole + fraction.padEnd(places, '0'))
}

function rowError(row: number, text: Text, zh: string, en: string) {
  return new Error(text(`第 ${row} 行：${zh}`, `Row ${row}: ${en}`))
}

function pricing(row: number, count: string, unit: string, price: string, subtotal: string, text: Text) {
  const cents = scaled(price, 2)
  const amount = scaled(subtotal, 2)
  if (cents === null || cents > 10_000_000_000n) throw rowError(row, text,
    '采购单价须为 0 至 1 亿元，最多 2 位小数。', 'Enter a purchase price from 0 to 100,000,000 with at most two decimal places.')
  if (amount === null) throw rowError(row, text, '采购小计须为非负数，最多 2 位小数。', 'Enter a non-negative purchase subtotal with at most two decimal places.')
  const inferred = !count && !unit
  let milli = scaled(count, 3)
  if (inferred) {
    // Some billed services have B:E merged. The subtotal can represent more than one item.
    if (!cents || !amount || amount * 1000n % cents !== 0n) throw rowError(row, text,
      '无法用采购小计和采购单价准确推算数量，请补齐数量和单位。', 'Cannot infer the exact quantity. Fill in the quantity and unit.')
    milli = amount * 1000n / cents
  }
  if (!milli || milli > 1_000_000_000n) throw rowError(row, text,
    '数量须大于 0 且不超过 100 万，最多 3 位小数。', 'Enter a positive quantity up to 1,000,000 with at most three decimal places.')
  if (!inferred && (!unit || unit.length > 20)) throw rowError(row, text, '单位须为 1 至 20 字。', 'Enter a unit of 1 to 20 characters.')
  if ((milli * cents + 500n) / 1000n !== amount) throw rowError(row, text,
    '采购小计与数量乘以采购单价后四舍五入到分的金额不符。', 'The purchase subtotal must match quantity × purchase price rounded to cents.')
  return { quantity: String(Number(milli) / 1000), unit: inferred ? '项' : unit, costPrice: (Number(cents) / 100).toFixed(2), amount, inferred }
}

interface ProductGroup {
  number: string
  product: string
  row: number
  first: number
  notes: string[]
}

export function parseQuoteWorkbook(bytes: Uint8Array, text: Text) {
  const { sheetName, sheet, lastRow } = readSheet(bytes, text)
  const lines: BidLine[] = []
  const contractRows: ContractRow[] = []
  const inferredKeys = new Set<number>()
  let totalCents = 0n
  let group: ProductGroup | undefined
  let groupCount = 0
  let noteCount = 0
  let inTotals = false

  function finishGroup() {
    if (!group) return
    const first = lines[group.first]
    if (!first) throw rowError(group.row, text, '该产品组没有计价物料。', 'This product group has no priced items.')
    // Keep every note once, including service descriptions before the first item or after the last one.
    first.remark = [first.remark, ...group.notes].filter(Boolean).join('\n')
    if (first.remark.length > 1000) throw rowError(group.row, text,
      '本组说明合并到首条物料后，备注超过 1000 字。', 'The first item remark exceeds 1,000 characters after adding group notes.')
  }

  for (let row = 2; row <= lastRow; row++) {
    const raw = headers.slice(1).map((_, i) => field(sheet, utils.encode_col(i + 1) + row, text))
    const values = raw.map(value => value.trim())
    // The export ends with merged A:H formula labels. Do not read their cached text or use them as totals.
    if (sheet[`A${row}`]?.f !== undefined && !values.some(Boolean) &&
      sheet['!merges']?.some(({ s, e }) => s.r === row - 1 && e.r === s.r && s.c === 0 && e.c === 7)) {
      inTotals = true
      continue
    }
    const number = field(sheet, `A${row}`, text).trim()
    const height = sheet['!rows']?.[row - 1]?.hpt
    function preserve(kind: ContractRow['kind']) {
      // Keep the original B:E service merges and standalone notes, not the editor's combined remark.
      const merged = !!sheet['!merges']?.some(({ s, e }) => s.r === row - 1 && e.r === s.r && s.c === 1 && e.c === (kind === 'group' ? 7 : 4))
      contractRows.push({ kind, number, name: raw[0], specification: raw[1], quantity: raw[2], unit: raw[3],
        taxRate: raw[6], remark: raw[7], height: height && height > 0 && height <= 409.5 ? height : null, merged })
    }
    if (!number && !values.some(Boolean)) {
      if (!inTotals) preserve('blank')
      continue
    }
    if (inTotals) throw rowError(row, text, '汇总后不能再有明细。', 'Items cannot follow the totals.')
    const [name, specification, count, unit, price, subtotal, taxRate, remark] = values
    const unpriced = !count && !unit && !price && !subtotal && !taxRate
    if (!name) throw rowError(row, text, '请填写名称。', 'Enter a name.')
    if (/^[1-9]\d*$/.test(number)) {
      if (!unpriced || name.length > 200) throw rowError(row, text,
        '产品组名称最多 200 字，组标题不能包含计价信息。', 'Use at most 200 characters for the product name and no pricing on the group header.')
      finishGroup()
      preserve('group')
      const note = [specification, remark].filter(Boolean).join('\n')
      group = { number, product: name, row, first: lines.length, notes: note ? [note] : [] }
      groupCount++
      if (note) noteCount++
      continue
    }
    if (!group || !/^[1-9]\d*\.[1-9]\d*$/.test(number) || number.split('.')[0] !== group.number) {
      throw rowError(row, text, '请核对项目编号和所属产品组（如 1、1.1）。', 'Check the item number and its product group (e.g. 1, 1.1).')
    }
    if (unpriced) {
      preserve('note')
      group.notes.push([`${number} ${name}`, specification, remark].filter(Boolean).join('\n'))
      noteCount++
      continue
    }
    if (lines.length >= 100) throw rowError(row, text, '最多导入 100 条计价物料。', 'Import at most 100 priced items.')
    if (name.length > 200) throw rowError(row, text, '物料名称最多 200 字。', 'Use at most 200 characters for the item name.')
    if (specification.length > 1000) throw rowError(row, text, '产品说明最多 1000 字。', 'Use at most 1,000 characters for the description.')
    if (taxRate.length > 20) throw rowError(row, text, '适用税率最多 20 字。', 'Use at most 20 characters for the tax rate.')
    if (remark.length > 1000) throw rowError(row, text, '备注最多 1000 字。', 'Use at most 1,000 characters for the remark.')
    const item = pricing(row, count, unit, price, subtotal, text)
    preserve('item')
    const key = lines.length
    if (item.inferred) inferredKeys.add(key)
    totalCents += item.amount
    if (totalCents > maxTotalCents) throw rowError(row, text, '采购合计不能超过一万亿元。', 'The purchase total must not exceed CNY 1 trillion.')
    lines.push({ key, groupKey: groupCount, product: group.product, category: '', name, specification, quantity: item.quantity,
      unit: item.unit, costPrice: item.costPrice, unitPrice: '', taxRate, remark })
  }
  finishGroup()
  if (!lines.length) throw new Error(text('合同清单须包含 1 至 100 条计价物料。', 'Provide 1 to 100 priced items.'))
  return { sheetName, lines, contractRows, groupCount, noteCount, inferredKeys, total: Number(totalCents) / 100 }
}

export type QuoteImport = ReturnType<typeof parseQuoteWorkbook>
