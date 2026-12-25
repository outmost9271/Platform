import { Alert, Box, Group, Stack, Table, Text } from '@mantine/core'
import { useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { formatMoney } from '@Shared/utils/currency'
import { quoteFilename, quoteHeadings, type ExternalQuote } from '../model/quoteExport'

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
      const { exportQuoteWorkbook } = await import('../model/exportQuoteWorkbook')
      const file = new Blob([exportQuoteWorkbook(quote, text)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const link = document.createElement('a')
      link.download = quoteFilename(quote, text)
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

  return <DraggableModal opened size="68rem" busy={saving} onClose={() => { if (!pending.current) onClose() }}
    title={text('导出报价单', 'Export quote')}>
    <Stack gap="md">
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <Stack gap={4} miw={0} style={{ overflowWrap: 'anywhere' }}>
          <Text fw={600}>{quote.project} · {quote.code}</Text>
          <Text size="sm">{quote.recipient ? text(`报价对象：${quote.recipient}`, `Quoted to: ${quote.recipient}`)
            : text('无渠道查看权限，导出时报价对象留空。', 'The recipient is omitted because channel access is restricted.')}</Text>
        </Stack>
        <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>{quote.date}</Text>
      </Group>
      <Box mah="44vh" style={{ overflow: 'auto' }} tabIndex={0} role="region" aria-label={text('报价单预览', 'Quote preview')}>
        <BusinessTable aria-label={text('对外报价明细', 'Quoted items')} layout="fixed" stickyHeader tabularNums
          horizontalSpacing="xs" verticalSpacing="xs" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          <Table.Thead><Table.Tr>{quoteHeadings(text).map((label, i) =>
            <Table.Th scope="col" key={label} w={['6%', '18%', '23%', '8%', '6%', '8%', '15%', '16%'][i]}
              ta={i === 3 || i >= 6 ? 'end' : 'start'}>{label}</Table.Th>)}</Table.Tr></Table.Thead>
          {quote.groups.map(({ product, items }, i) => <Table.Tbody key={i}>
            <Table.Tr><Table.Th scope="rowgroup" colSpan={8} bg="var(--app-page-field)">{i + 1}. {product}</Table.Th></Table.Tr>
            {items.map(item => <Table.Tr key={item.number}>
              <Table.Td>{item.number}</Table.Td><Table.Td>{item.name}</Table.Td><Table.Td>{item.specification}</Table.Td>
              <Table.Td ta="end">{item.quantity}</Table.Td><Table.Td>{item.unit}</Table.Td><Table.Td>{item.taxRate}</Table.Td>
              <Table.Td ta="end">{formatMoney(item.unitPrice)}</Table.Td><Table.Td ta="end">{formatMoney(item.amount)}</Table.Td>
            </Table.Tr>)}
          </Table.Tbody>)}
        </BusinessTable>
      </Box>
      <Group justify="space-between">
        <Text size="sm" c="dimmed">{text('仅导出上方明细，不含采购成本、折扣率、毛利和下游转售价。',
          'Only the items above are exported. Costs, discounts, margins and resale prices are excluded.')}</Text>
        <Text fw={600}>{text('我司含税报价', 'Our quote incl. tax')}　{formatMoney(quote.total)}</Text>
      </Group>
      {unsaved && <Text size="sm" c="orange" role="status">{text('此次导出包含未保存的修改，不会自动保存或提交审批。',
        'This export includes unsaved edits. It does not save or submit the quote.')}</Text>}
      {failed && <Alert color="red" role="alert">{text('未能生成报价单，请重试。', 'Could not generate the workbook. Please try again.')}</Alert>}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={onClose} cancelDisabled={saving}
        submitLabel={text('下载 Excel', 'Download Excel')} onSubmitClick={download} saving={saving} />
    </Stack>
  </DraggableModal>
}
