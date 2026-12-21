import type { PriceSheet } from '../api/projectApi'
import { validateSheet, type BidDraft } from './bidDraft'

type Text = (zh: string, en: string) => string
const columns = ['产品名称', '规格说明', '数量', '单位', '含税单价', '成本说明']
// Keep spreadsheet programs from evaluating text as a formula. Escape literal leading apostrophes too.
const needsPrefix = /^(?:['\t\r\n]|\s*[=+@-])/

function cell(value: string) {
  const safe = needsPrefix.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function costSheetCsv(sheet: Pick<PriceSheet, 'lines' | 'note'>) {
  const rows = sheet.lines.map(({ name, specification, quantity, unit, unitPrice }, index) =>
    [name, specification, String(quantity), unit, unitPrice.toFixed(2), index === 0 ? sheet.note : ''])
  if (!rows.length && sheet.note) rows.push(['', '', '', '', '', sheet.note])
  return '\uFEFF' + [columns, ...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

// Match one complete field at the current position, including quoted commas and multiline specifications.
function readRows(source: string, text: Text) {
  const invalid = text('文件格式不正确，请按成本单模板填写。', 'Invalid file. Use the cost sheet template.')
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n?|\n|$)/y
  const rows: string[][] = []
  let row: string[] = []
  while (field.lastIndex < source.length) {
    const match = field.exec(source)
    if (!match || row.length >= columns.length) throw new Error(invalid)
    const value = match[2] ?? match[1].replaceAll('""', '"')
    row.push(value.startsWith("'") && needsPrefix.test(value.slice(1)) ? value.slice(1) : value)
    if (match[3] === ',') {
      if (field.lastIndex === source.length) row.push('')
      else continue
    }
    if (row.some(Boolean)) {
      if (row.length !== columns.length) throw new Error(invalid)
      rows.push(row)
      if (rows.length > 101) throw new Error(text('成本明细不能超过 100 条', 'Enter at most 100 items.'))
    }
    row = []
  }
  const header = rows.shift()
  if (!header || columns.some((name, index) => header[index] !== name)) throw new Error(invalid)
  if (!rows.length) throw new Error(text('文件没有成本数据，未覆盖原单。', 'No cost data found. The sheet was not changed.'))
  return rows
}

export function parseCostSheetCsv(source: string, text: Text): BidDraft {
  if (source.includes('\u0000') || source.includes('\uFFFD')) {
    throw new Error(text('请使用 UTF-8 编码的 CSV 文件。', 'Use a UTF-8 CSV file.'))
  }
  const rows = readRows(source.replace(/^\uFEFF/, ''), text)
  if (rows.slice(1).some(row => row[5])) {
    throw new Error(text('整单成本说明只需填写在首条明细中。', 'Enter the sheet notes only on the first row.'))
  }
  const note = rows[0][5]
  const notesOnly = rows.length === 1 && !rows[0].slice(0, 5).some(Boolean)
  const lines = notesOnly ? [] : rows.map(([name, specification, quantity, unit, unitPrice], key) =>
    ({ name, specification, quantity, unit, unitPrice, key }))
  const draft = { note, lines }
  const report = validateSheet(draft, text, 'cost')
  if (!report.input) {
    for (const [index, { errors }] of report.rows.entries()) {
      const error = Object.values(errors)[0]
      if (error) throw new Error(text(`明细 ${index + 1}：${error}`, `Item ${index + 1}: ${error}`))
    }
    throw new Error(report.countError || report.totalError || report.noteError)
  }
  return draft
}
