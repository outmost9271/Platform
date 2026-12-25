import { Alert, Box, Group, Stack, Table, Text } from '@mantine/core'
import { useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { formatMoney } from '@Shared/utils/currency'
import { capitalAmount, quoteFilename, quoteHeadings, type ExternalQuote } from '../model/quoteExport'

export function ExportQuote({ quote, unsaved, onClose }: { quote: ExternalQuote; unsaved: boolean; onClose: () => void }) {
  const text = useBilingualText()
  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  async function download() {
    if (pending.current) return
    pending.current = true
    setSaving(true)
    setFailed(false)
    try {
      const { exportQuoteWorkbook, templateUrl } = await import('../model/exportQuoteWorkbook')
      const template = await fetch(templateUrl)
      if (!template.ok) throw new Error('Contract template unavailable')
      const data = exportQuoteWorkbook(quote, new Uint8Array(await template.arrayBuffer()))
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

  return <DraggableModal opened size="76rem" busy={saving} onClose={() => { if (!pending.current) onClose() }}
    title={text('导出报价单', 'Export quote')}>
    <Stack gap="md">
      <Group justify="space-between">
        <Text fw={600}>{quoteFilename}</Text>
        <Text fw={600}>{text('我司含税报价', 'Our quote incl. tax')}　{formatMoney(quote.total)}</Text>
      </Group>
      <Box mah="52vh" style={{ overflow: 'auto' }} tabIndex={0} role="region" aria-label={text('报价单预览', 'Quote preview')}>
        <BusinessTable aria-label={text('对外报价明细', 'Quoted items')} layout="fixed" stickyHeader tabularNums
          horizontalSpacing="xs" verticalSpacing="xs" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          <Table.Thead><Table.Tr>{quoteHeadings.map((label, i) =>
            <Table.Th scope="col" key={label} w={['5%', '16%', '15%', '6%', '6%', '11%', '11%', '9%', '21%'][i]} ta="center">
              {label}
            </Table.Th>)}</Table.Tr></Table.Thead>
          <Table.Tbody>{quote.rows.map((row, i) => <Table.Tr key={i} fw={row.kind === 'group' ? 600 : undefined}>
            <Table.Td>{row.number}</Table.Td>
            <Table.Td colSpan={!row.merged ? 1 : row.kind === 'group' ? 7 : 4}>{row.name}</Table.Td>
            {!row.merged && <><Table.Td>{row.specification}</Table.Td><Table.Td>{row.quantity}</Table.Td><Table.Td>{row.unit}</Table.Td></>}
            {(!row.merged || row.kind !== 'group') && <>
              <Table.Td ta="end">{row.unitPrice !== undefined && formatMoney(row.unitPrice)}</Table.Td>
              <Table.Td ta="end">{row.amount !== undefined && formatMoney(row.amount)}</Table.Td>
              <Table.Td>{row.taxRate}</Table.Td>
            </>}
            <Table.Td>{row.remark}</Table.Td>
          </Table.Tr>)}</Table.Tbody>
          <Table.Tfoot>
            <Table.Tr><Table.Td colSpan={8}>总价：{capitalAmount(quote.total)}</Table.Td><Table.Td /></Table.Tr>
            <Table.Tr><Table.Td colSpan={8}>小写合计： {formatMoney(quote.total)}</Table.Td><Table.Td /></Table.Tr>
          </Table.Tfoot>
        </BusinessTable>
      </Box>
      <Text size="sm" c="dimmed">{text('按合同产品清单原版式导出。单价和小计为我司含税价，请核对原清单中的说明和备注。',
        'Uses the contract list layout with our tax-inclusive prices. Check the original descriptions and remarks before sharing.')}</Text>
      {unsaved && <Text size="sm" c="orange" role="status">{text('此次导出包含未保存的修改，不会自动保存或提交审批。',
        'This export includes unsaved edits. It does not save or submit the quote.')}</Text>}
      {failed && <Alert color="red" role="alert">{text('未能生成报价单，请重试。', 'Could not generate the workbook. Please try again.')}</Alert>}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={onClose} cancelDisabled={saving}
        submitLabel={text('下载 Excel', 'Download Excel')} onSubmitClick={download} saving={saving} />
    </Stack>
  </DraggableModal>
}
