import { CFB, utils } from 'xlsx'
import { capitalAmount, quoteHeadings, type ExternalQuote } from './quoteExport'

function escapeText(value: string) {
  return value.replace(/_x[0-9a-f]{4}_/gi, token => `_x005F_${token.slice(1)}`)
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// The supplied 05_合同产品清单 workbook, stripped of all product rows, prices and formula caches.
// Its package, style table, sheet name, header, column widths, view and margins are kept verbatim.
export const templateUrl = new URL('./contractTemplate.xlsx', import.meta.url)

export function exportQuoteWorkbook(quote: ExternalQuote, template: Uint8Array): ArrayBuffer {
  const zip = CFB.read(template, { type: 'buffer' })
  const decoder = new TextDecoder(), encoder = new TextEncoder()
  const read = (path: string) => decoder.decode(new Uint8Array(CFB.find(zip, path).content))
  const replace = (path: string, xml: string) => CFB.utils.cfb_add(zip, path, encoder.encode(xml))
  const sheetPath = '/xl/worksheets/sheet1.xml', stringsPath = '/xl/sharedStrings.xml'
  const rows: string[] = [], merges: string[] = [], subtotals: string[] = []
  const strings = new Map([...quoteHeadings, ''].map((value, index) => [value, index]))
  let references = quoteHeadings.length
  const stringCell = (address: string, value: string, style: number) => {
    if (!strings.has(value)) strings.set(value, strings.size)
    references++
    return `<c r="${address}" t="s" s="${style}"><v>${strings.get(value)}</v></c>`
  }
  const merge = (range: string) => merges.push(`<mergeCell ref="${range}"/>`)
  for (const [index, row] of quote.rows.entries()) {
    const n = index + 2
    const height = row.height === null ? '' : ` ht="${Number.isInteger(row.height) ? row.height.toFixed(1) : row.height}" customHeight="true"`
    if (row.merged) merge(`B${n}:${row.kind === 'group' ? 'H' : 'E'}${n}`)
    const values = [row.number, row.name, row.specification, row.quantity, row.unit, row.unitPrice, row.amount, row.taxRate, row.remark]
    const styles = row.kind === 'group' ? [2, 2, 3, 3, 3, 3, 3, 3, 3]
      : row.merged || row.kind === 'note' ? [3, 4, 4, 4, 4, 5, 5, 3, 4] : [3, 3, 3, 3, 3, 5, 5, 3, 4]
    const cells = values.map((value, column) => {
      const ref = utils.encode_col(column) + n
      if (typeof value === 'number') return `<c r="${ref}" t="n" s="5"><v>${value}</v></c>`
      return stringCell(ref, value ?? '', styles[column])
    })
    if (row.kind === 'item') subtotals.push(`G${n}`)
    rows.push(`<row r="${n}"${height}>${cells.join('')}</row>`)
  }

  // Only the two known template formulas are emitted. The addresses are generated from priced rows, not user text.
  const sum = `SUM(${subtotals.join('+')})`
  const amount = `SUMPRODUCT(${sum})`
  const formula = `CONCATENATE("总价：",SUBSTITUTE(SUBSTITUTE(IF(ROUND(${amount},2),TEXT(${amount},";负")&amp;TEXT(INT(ABS(${amount})+0.5%),"[dbnum2]G/通用格式圆;;")
&amp;TEXT(RIGHT(TEXT(${amount},".00"),2),"[dbnum2]0角0分;;整"),),"零角",IF(${amount}^2&lt;1,,"零")),"零分","整"))`
  function totalRow(expression: string, cached: string) {
    const n = rows.length + 2
    merge(`A${n}:H${n}`)
    const blanks = Array.from('BCDEFGHI', column => stringCell(column + n, '', 3)).join('')
    rows.push(`<row r="${n}"><c r="A${n}" t="str" s="3"><f>${expression}</f><v>${cached}</v></c>${blanks}</row>`)
  }
  totalRow(formula, `总价：${capitalAmount(quote.total)}`)
  totalRow(`CONCATENATE("小写合计： ￥",TEXT(${sum},"#,##0.00"))`,
    `小写合计： ￥${quote.total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
  replace(sheetPath, read(sheetPath).replace('A1:I1"', `A1:I${rows.length + 1}"`)
    .replace('</sheetData>', `${rows.join('')}</sheetData><mergeCells count="${merges.length}">${merges.join('')}</mergeCells>`))
  const entries = Array.from(strings.keys()).slice(quoteHeadings.length).map(value => {
    const preserve = /^\s|\s$/.test(value) ? ' xml:space="preserve"' : ''
    return value ? `<si><t${preserve}>${escapeText(value)}</t></si>` : '<si><t/></si>'
  })
  // The source exporter counts one extra shared-string placeholder per priced item.
  replace(stringsPath, read(stringsPath).replace('count="9" uniqueCount="9"', `count="${references + subtotals.length}" uniqueCount="${strings.size}"`)
    .replace('</sst>', () => entries.join('') + '</sst>'))
  return new Uint8Array(CFB.write(zip, { type: 'array', fileType: 'zip', compression: true })).buffer
}
