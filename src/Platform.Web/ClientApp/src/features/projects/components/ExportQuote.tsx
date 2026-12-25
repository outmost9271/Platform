import { Alert, Box, FileInput, Group, Stack, Table, Text } from '@mantine/core'
import { useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { formatMoney } from '@Shared/utils/currency'
import { useContractFile } from '../hooks/useContractFile'
import { applyContractLayout, capitalAmount, columnWidths, quoteFilename, quoteHeadings, type ExternalQuote } from '../model/quoteExport'
import styles from './ExportQuote.module.css'

const totalWidth = columnWidths.reduce((sum, width) => sum + width, 0)
const price = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function ContractPreview({ quote }: { quote: ExternalQuote }) {
  const text = useBilingualText()
  return <Box className={styles.paper} tabIndex={0} role="region" aria-label={text('报价单预览', 'Quote preview')}>
    <BusinessTable aria-label={text('对外报价明细', 'Quoted items')} layout="fixed" className={styles.sheet}>
      <colgroup>{columnWidths.map((width, i) => <col key={i} style={{ width: `${width / totalWidth * 100}%` }} />)}</colgroup>
      <Table.Thead><Table.Tr>{quoteHeadings.map(label => <Table.Th scope="col" key={label}>{label}</Table.Th>)}</Table.Tr></Table.Thead>
      <Table.Tbody>{quote.rows.map((row, i) => <Table.Tr key={i} data-kind={row.kind} style={{ height: `${row.height ?? 15}pt` }}>
        <Table.Td>{row.number}</Table.Td>
        <Table.Td colSpan={!row.merged ? 1 : row.kind === 'group' ? 7 : 4}>{row.name}</Table.Td>
        {!row.merged && <><Table.Td>{row.specification}</Table.Td><Table.Td>{row.quantity}</Table.Td><Table.Td>{row.unit}</Table.Td></>}
        {(!row.merged || row.kind !== 'group') && <>
          <Table.Td data-money>{row.unitPrice !== undefined && price.format(row.unitPrice)}</Table.Td>
          <Table.Td data-money>{row.amount !== undefined && price.format(row.amount)}</Table.Td>
          <Table.Td>{row.taxRate}</Table.Td>
        </>}
        <Table.Td>{row.remark}</Table.Td>
      </Table.Tr>)}</Table.Tbody>
      <Table.Tfoot>
        <Table.Tr><Table.Td colSpan={8}>总价：{capitalAmount(quote.total)}</Table.Td><Table.Td /></Table.Tr>
        <Table.Tr><Table.Td colSpan={8}>小写合计： ￥{price.format(quote.total)}</Table.Td><Table.Td /></Table.Tr>
      </Table.Tfoot>
    </BusinessTable>
  </Box>
}

export function ExportQuote({ quote, unsaved, onClose }: { quote: ExternalQuote; unsaved: boolean; onClose: () => void }) {
  const text = useBilingualText()
  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const source = useContractFile()
  const output = source.preview ? applyContractLayout(quote, source.preview) : quote
  const blocked = !output || (!!source.file && !source.preview)

  function cancel() {
    if (pending.current) return
    source.cancel()
    onClose()
  }

  async function download() {
    if (pending.current || blocked) return
    pending.current = true
    setSaving(true)
    setFailed(false)
    try {
      const { exportQuoteWorkbook, templateUrl } = await import('../model/exportQuoteWorkbook')
      const template = await fetch(templateUrl)
      if (!template.ok) throw new Error('Contract template unavailable')
      const data = exportQuoteWorkbook(output, new Uint8Array(await template.arrayBuffer()))
      const file = new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const link = document.createElement('a')
      link.download = quoteFilename
      const url = URL.createObjectURL(file)
      try {
        link.href = url
        link.click()
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      }
      onClose()
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
      pending.current = false
    }
  }

  return <DraggableModal opened size="88rem" busy={saving} onClose={cancel} title={text('导出报价单', 'Export quote')}>
    <Stack gap="md">
      <Group justify="space-between">
        <Text fw={600}>{quoteFilename}</Text>
        <Text fw={600}>{text('我司含税报价', 'Our quote incl. tax')}　{formatMoney(quote.total)}</Text>
      </Group>
      {!quote.hasLayout && <Group align="center" justify="space-between">
        <Text size="sm" c="dimmed" role="status">{source.reading ? text('正在核对原清单…', 'Checking the original list…')
          : source.preview && output ? text('已套用原清单的行高、合并和备注，不改动当前报价。', 'Original layout restored for this export only.')
            : text('这张报价没有原始版式。可选择对应的原清单恢复说明行和备注，无需重新报价。',
              'No original layout saved. Choose the matching workbook to restore descriptions and remarks without repricing.')}</Text>
        <FileInput w="20rem" aria-label={text('套用原清单', 'Use original workbook')} placeholder={text('选择原清单（可选）', 'Original workbook (optional)')}
          accept=".xlsx" clearable value={source.file} disabled={saving} onChange={source.select}
          clearButtonProps={{ 'aria-label': text('取消套用原清单', 'Remove original workbook') }} />
      </Group>}
      {(source.error || !output) && <Alert color="red" role="alert">{source.error || text(
        '原清单和当前报价的产品、物料顺序、规格、数量、单位或税率不一致。请重选或清除文件。',
        'Product groups, item order, specifications, quantities, units or tax rates differ. Choose a matching file or clear it.')}</Alert>}
      {!blocked && <ContractPreview quote={output} />}
      {output?.hasLayout && <Text size="sm" c="dimmed">{text('只替换单价、小计和合计金额。请核对原清单中的说明和备注。',
        'Only prices, subtotals and totals change. Check the original descriptions and remarks before sharing.')}</Text>}
      {unsaved && <Text size="sm" c="orange" role="status">{text('此次导出包含未保存的修改，不会自动保存或提交审批。',
        'This export includes unsaved edits. It does not save or submit the quote.')}</Text>}
      {failed && <Alert color="red" role="alert">{text('未能生成报价单，请重试。', 'Could not generate the workbook. Please try again.')}</Alert>}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={cancel} cancelDisabled={saving} submitDisabled={blocked}
        submitLabel={text('下载 Excel', 'Download Excel')} onSubmitClick={download} saving={saving} />
    </Stack>
  </DraggableModal>
}
