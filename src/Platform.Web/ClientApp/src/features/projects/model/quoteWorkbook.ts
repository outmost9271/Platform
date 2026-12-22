import { read, utils, type CellObject, type WorkBook, type WorkSheet } from 'xlsx'
import { validateSheet, type BidLine } from './bidDraft'

type Text = (zh: string, en: string) => string
const headers = ['序号', '产品名称', '产品型号', '开票名称', '物料说明', '购买数量', '自带数量', '单位', '增值税税率',
  '含税单价(元)', '分项含税总价(元)', '产品含税总价(元)']
const oleSignature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

function readSheet(bytes: Uint8Array, text: Text) {
  const invalid = text('无法读取报价单，请选择未加密的 Excel 97–2003 工作簿（.xls）。',
    'Select a readable, unencrypted Excel 97–2003 workbook (.xls).')
  // The reader also accepts plain text and ZIP files. Only accept the binary template.
  if (!oleSignature.every((value, index) => bytes[index] === value)) throw new Error(invalid)
  let book: WorkBook
  try {
    book = read(bytes, { type: 'array', cellHTML: false, cellFormula: false, cellDates: true })
  } catch {
    throw new Error(invalid)
  }
  const matches = book.SheetNames.filter((name, index) => {
    const sheet = book.Sheets[name]
    return sheet && !book.Workbook?.Sheets?.[index]?.Hidden && headers.every((header, column) => {
      const value = sheet[utils.encode_col(column) + '1']?.v
      return typeof value === 'string' && value.normalize('NFKC').replace(/\s/g, '') === header
    })
  })
  if (!matches.length) throw new Error(text('未找到产品报价单，请核对首行从「序号」到「产品含税总价(元)」的 12 列及顺序。',
    'Expected the 12 product quotation columns in order in the first row.'))
  if (matches.length > 1) throw new Error(text('发现多张产品报价单，请只保留一张再导入。', 'Keep just one product quotation sheet before importing.'))
  return { sheetName: matches[0], sheet: book.Sheets[matches[0]] }
}

function numeric(value: string) {
  return /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(value) ? value.replaceAll(',', '') : value
}

function readLine(sheet: WorkSheet, row: number, key: number, text: Text): BidLine {
  function field(column: string) {
    let address = column + row
    // Only propagate the two product fields inside actual vertical merges, never a quantity or price.
    if (column === 'B' || column === 'C') {
      const col = utils.decode_col(column)
      const merge = sheet['!merges']?.find(({ s, e }) => s.c === col && e.c === col && s.r <= row - 1 && row - 1 <= e.r)
      if (merge) address = column + (merge.s.r + 1)
    }
    const cell: CellObject | undefined = sheet[address]
    if (!cell || cell.t === 'z') return ''
    if (cell.t !== 'n' && cell.t !== 's') throw new Error(text(`请检查 ${address}，该单元格须为文本或数字。`,
      `Expected text or a number in ${address}.`))
    // Preserve percentage formats and identifiers, but never use a rounded display value for money or quantity.
    return String(column === 'F' || column === 'J' ? cell.v : cell.w ?? cell.v).trim()
  }
  const serial = field('A')
  const model = field('C')
  const invoice = field('D')
  const included = field('G')
  const tax = field('I')
  const specification = [
    invoice && `开票名称：${invoice}`,
    [model && `型号：${model}`, serial && `序号：${serial}`].filter(Boolean).join(' · '),
    [tax && `税率：${tax}`, included && included !== '-' && `自带数量：${included}`].filter(Boolean).join(' · '),
    field('E'),
  ].filter(Boolean).join('\n')
  return { key, name: field('B'), specification, quantity: numeric(field('F')), unit: field('H'),
    unitPrice: numeric(field('J').replace(/^[¥￥]\s*(?=\d)/, '')) }
}

export function parseQuoteWorkbook(bytes: Uint8Array, text: Text) {
  const { sheet, sheetName } = readSheet(bytes, text)
  // Styled blank rows and the two vendor totals (K/L) are not billable items.
  const rows = new Set<number>()
  for (const address of Object.keys(sheet)) {
    if (/^[A-J]\d+$/.test(address) && String(sheet[address]?.v ?? '').trim()) {
      const row = Number(address.slice(1))
      if (row > 1) rows.add(row)
    }
  }
  if (!rows.size || rows.size > 100) throw new Error(text('报价单须包含 1 至 100 条明细。', 'Provide 1 to 100 quote items.'))
  const rowNumbers = [...rows].sort((a, b) => a - b)
  const lines = rowNumbers.map((row, key) => readLine(sheet, row, key, text))
  const report = validateSheet({ lines, note: '' }, text)
  for (const [index, { errors }] of report.rows.entries()) {
    // Blank prices are intentional in the vendor template. Keep them blank until the user fills them in.
    const fields = ['name', 'specification', 'quantity', 'unit', 'unitPrice'] as const
    const field = fields.find(key => errors[key] && (key !== 'unitPrice' || lines[index].unitPrice))
    if (field) {
      const label = { name: '产品名称', specification: '规格说明', quantity: '购买数量', unit: '单位', unitPrice: '含税单价' }[field]
      throw new Error(text(`第 ${rowNumbers[index]} 行${label}：${errors[field]}`, `Row ${rowNumbers[index]} (${field}): ${errors[field]}`))
    }
  }
  if (report.totalError) throw new Error(report.totalError)
  return { sheetName, lines, total: report.total, missingPrices: lines.filter(line => !line.unitPrice).length }
}

export type QuoteImport = ReturnType<typeof parseQuoteWorkbook>
