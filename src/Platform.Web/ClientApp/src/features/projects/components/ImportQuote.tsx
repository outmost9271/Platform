import { Alert, Box, FileInput, Group, Stack, Table, Text } from '@mantine/core'
import { useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { formatMoney } from '@Shared/utils/currency'
import type { QuoteImport } from '../model/quoteWorkbook'

interface ImportProps {
  replacing: boolean
  onClose: () => void
  onImport: (lines: QuoteImport['lines']) => void
}

export function ImportQuote({ replacing, onClose, onImport }: ImportProps) {
  const text = useBilingualText()
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<QuoteImport>()
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')

  async function select(file: File | null) {
    setFile(file)
    setPreview(undefined)
    setError('')
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.xls') || file.size > 1024 * 1024) {
      setError(text('请选择不超过 1 MB 的 .xls 文件。', 'Choose an .xls file up to 1 MB.'))
      return
    }
    setReading(true)
    try {
      const [{ parseQuoteWorkbook }, buffer] = await Promise.all([import('../model/quoteWorkbook'), file.arrayBuffer()])
      try {
        setPreview(parseQuoteWorkbook(new Uint8Array(buffer), text))
      } catch (reason) {
        if (!(reason instanceof Error)) throw reason
        setError(reason.message)
      }
    } catch {
      setError(text('读取失败，请重新选择文件。', 'Could not read the file. Choose it again.'))
    } finally {
      setReading(false)
    }
  }

  return <DraggableModal opened title={text('导入报价单', 'Import quote')} size="xl" busy={reading}
    withCloseButton={!reading} onClose={() => { if (!reading) onClose() }}>
    <Stack gap="md">
      <FileInput label={text('报价单文件', 'Quote file')} placeholder={text('选择 .xls 文件（最多 1 MB）', 'Choose an .xls file (up to 1 MB)')}
        description={text('使用原始 12 列产品报价单。文件只在本机读取，不会上传。', 'Use the original 12-column product quote. The file stays on this device.')}
        required accept=".xls" value={file} disabled={reading} onChange={select} error={error || undefined} />
      {reading && <Text role="status" size="sm">{text('正在读取报价单…', 'Reading quote…')}</Text>}
      {preview && <Stack gap="xs">
        <Group justify="space-between" role="status" wrap="wrap">
          <Text size="sm" fw={600}>{preview.sheetName} · {text(`${preview.lines.length} 条明细`, `${preview.lines.length} items`)}</Text>
          <Text size="sm" fw={600} c={preview.missingPrices ? 'orange' : undefined}>{preview.total === null
            ? text(`${preview.missingPrices} 条待补含税单价`, `${preview.missingPrices} prices to fill in`)
            : text(`含税合计 ${formatMoney(preview.total)}`, `Total incl. tax ${formatMoney(preview.total)}`)}</Text>
        </Group>
        <Box mah="32vh" style={{ overflow: 'auto' }}>
          <BusinessTable aria-label={text('报价导入预览', 'Quote import preview')} layout="fixed" stickyHeader tabularNums verticalSpacing="xs">
            <Table.Thead><Table.Tr>
              <Table.Th scope="col" w="25%">{text('产品名称', 'Product')}</Table.Th>
              <Table.Th scope="col">{text('规格说明', 'Specification')}</Table.Th>
              <Table.Th scope="col" w="8.5rem" ta="end">{text('购买数量', 'Quantity')}</Table.Th>
              <Table.Th scope="col" w="10rem" ta="end">{text('含税单价', 'Unit price incl. tax')}</Table.Th>
            </Table.Tr></Table.Thead>
            <Table.Tbody>{preview.lines.map(line => <Table.Tr key={line.key}>
              <Table.Td>{line.name}</Table.Td>
              <Table.Td><Text size="sm" c="dimmed" lineClamp={2} title={line.specification}>{line.specification || '—'}</Text></Table.Td>
              <Table.Td ta="end">{line.quantity} <Text span size="xs" c="dimmed">{line.unit}</Text></Table.Td>
              <Table.Td ta="end" fw={600}>{line.unitPrice ? formatMoney(Number(line.unitPrice)) : text('待补', 'Not set')}</Table.Td>
            </Table.Tr>)}</Table.Tbody>
          </BusinessTable>
        </Box>
      </Stack>}
      <Text size="sm" c="dimmed">{text('按购买数量和含税单价重新计算金额，不导入表内总价。空白单价需在保存或提交前补齐。',
        'Totals are recalculated from purchased quantities and tax-inclusive prices. Fill in missing prices before saving or submitting.')}</Text>
      {replacing && <Alert color="orange">{text('导入将替换当前全部明细，包括未保存的修改。报价说明保留不变。',
        'Importing replaces all items, including unsaved changes. Quote notes are kept.')}</Alert>}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={onClose} cancelDisabled={reading}
        submitLabel={replacing ? text('确认替换明细', 'Replace items') : text('确认导入', 'Import')}
        submitColor={replacing ? 'orange' : undefined} submitDisabled={!preview} saving={reading}
        onSubmitClick={() => { if (preview) onImport(preview.lines) }} />
    </Stack>
  </DraggableModal>
}
