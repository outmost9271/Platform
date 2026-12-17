import { expect, it } from 'vitest'
import { cleanReportSelection } from './reportClipboard'

it('removes only line breaks at the edges of a copied selection', () => {
  expect(cleanReportSelection('完成今日目标。\n\n')).toBe('完成今日目标。')
  expect(cleanReportSelection('\n第一段。\r\n\r\n第二段。\n')).toBe('第一段。\n\n第二段。')
  expect(cleanReportSelection('  保留行内空格  ')).toBe('  保留行内空格  ')
})
