import { CFB, utils } from 'xlsx'
import { quoteHeadings, type ExternalQuote } from './quoteExport'

// A single printable sheet. SheetJS CE's worksheet writer does not retain custom fonts, fills or alignment;
// use its ZIP container for this small fixed-format Office Open XML document.
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rels = 'http://schemas.openxmlformats.org/package/2006/relationships'
const contentTypes = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`

const formats = {
  normal: [0, 0, 'left', 0], title: [1, 2, 'center', 0], label: [2, 0, 'left', 0],
  header: [3, 2, 'center', 0], group: [2, 3, 'left', 0], center: [0, 0, 'center', 0],
  price: [0, 0, 'right', 4], totalLabel: [2, 3, 'right', 0], total: [2, 3, 'right', 4],
} as const
type Format = keyof typeof formats
const styles = `<styleSheet xmlns="${ns}">
  <fonts count="4">${['<sz val="10"/><color rgb="FF20333A"/>', '<b/><sz val="17"/><color rgb="FFFFFFFF"/>',
    '<b/><sz val="11"/><color rgb="FF09594F"/>', '<b/><sz val="10"/><color rgb="FFFFFFFF"/>']
    .map(font => `<font>${font}<name val="Microsoft YaHei"/></font>`).join('')}</fonts>
  <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    ${['FF086658', 'FFE4F3F0'].map(color => `<fill><patternFill patternType="solid"><fgColor rgb="${color}"/><bgColor indexed="64"/></patternFill></fill>`).join('')}
  </fills>
  <borders count="2"><border/><border><bottom style="thin"><color rgb="FFD9E4E3"/></bottom></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${Object.keys(formats).length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    ${Object.values(formats).map(([font, fill, align, num]) =>
    `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyNumberFormat="1"><alignment horizontal="${align}" vertical="center" wrapText="1"/></xf>`).join('')}</cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

function escapeText(value: string) {
  return value.replace(/_x[0-9a-f]{4}_/gi, token => `_x005F_${token.slice(1)}`)
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function lineCount(value: string, width: number) {
  return value.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.replace(/[^\u0020-\u007e]/gu, 'xx').length / width)), 0)
}

type Cell = [value: string | number, style?: Format, span?: number]
export function exportQuoteWorkbook(quote: ExternalQuote, text: (zh: string, en: string) => string): ArrayBuffer {
  const rows: string[] = [], merges: string[] = []
  const title = text('报价单', 'Quotation')
  const widths = [9, 26, 42, 13, 9, 11, 19, 22]
  function row(height: number, cells: Cell[]) {
    const n = rows.length + 1
    let column = 0
    const body = cells.map(([value, style = 'normal', span = 1]) => {
      const ref = utils.encode_col(column) + n
      column += span
      if (span > 1) merges.push(`<mergeCell ref="${ref}:${utils.encode_col(column - 1)}${n}"/>`)
      const attrs = `r="${ref}" s="${Object.keys(formats).indexOf(style) + 1}"`
      // Inline strings cannot become formulas, even for user-supplied values beginning with '='.
      return typeof value === 'number' ? `<c ${attrs} t="n"><v>${value}</v></c>`
        : `<c ${attrs} t="inlineStr"><is><t xml:space="preserve">${escapeText(value)}</t></is></c>`
    }).join('')
    rows.push(`<row r="${n}" ht="${Math.min(409, height)}" customHeight="1">${body}</row>`)
  }
  row(38, [[title, 'title', 8]])
  row(Math.max(25, lineCount(quote.project, 72) * 17), [[text('项目名称', 'Project'), 'label', 2], [quote.project, 'normal', 4],
    [text('报价单号', 'Quote no.'), 'label'], [quote.code]])
  row(Math.max(25, lineCount(quote.recipient ?? '', 72) * 17), [[text('报价对象', 'Quoted to'), 'label', 2], [quote.recipient ?? '', 'normal', 4],
    [text('导出日期', 'Export date'), 'label'], [quote.date]])
  row(27, quoteHeadings(text).map(label => [label, 'header']))
  for (const [index, group] of quote.groups.entries()) {
    row(Math.max(24, 17 * lineCount(group.product, 130)), [[`${index + 1}. ${group.product}`, 'group', 8]])
    for (const item of group.items) {
      const lines = Math.max(lineCount(item.name, 23), lineCount(item.specification, 37), lineCount(item.unit, 8), lineCount(item.taxRate, 10))
      row(10 + 16 * lines, [[item.number, 'center'], [item.name], [item.specification], [item.quantity, 'center'],
        [item.unit, 'center'], [item.taxRate, 'center'], [item.unitPrice, 'price'], [item.amount, 'price']])
    }
  }
  row(30, [[text('含税合计（元）', 'Total incl. tax (CNY)'), 'totalLabel', 7], [quote.total, 'total']])
  row(26, [[text('以上价格均含税。单价保留两位小数，合计以各项含税小计之和为准。',
    'All prices include tax. Unit prices are rounded to two decimals. The total is the sum of the subtotals.'), 'normal', 8]])

  const zip = CFB.utils.cfb_new()
  const encoder = new TextEncoder()
  const add = (path: string, xml: string) => CFB.utils.cfb_add(zip, path, encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${xml}`))
  add('[Content_Types].xml', contentTypes)
  add('_rels/.rels', `<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  add('xl/workbook.xml', `<workbook xmlns="${ns}" xmlns:r="${rel}">
    <bookViews><workbookView/></bookViews><sheets><sheet name="${escapeText(title)}" sheetId="1" r:id="rId1"/></sheets>
    <definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${escapeText(title)}'!$1:$4</definedName></definedNames>
  </workbook>`)
  add('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${rels}">
    <Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/>
    <Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`)
  add('xl/styles.xml', styles)
  add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${ns}">
    <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:H${rows.length}"/>
    <sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>
    <sheetData>${rows.join('')}</sheetData><mergeCells count="${merges.length}">${merges.join('')}</mergeCells>
    <pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
    <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
  </worksheet>`)
  return new Uint8Array(CFB.write(zip, { type: 'array', fileType: 'zip', compression: true })).buffer
}
