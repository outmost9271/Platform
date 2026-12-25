import { Alert, Box, FileInput, Group, Stack, Table, Text } from '@mantine/core'
import { useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { formatMoney } from '@Shared/utils/currency'
import type { BidLine } from '../model/bidDraft'
import type { QuoteImport } from '../model/quoteWorkbook'

interface ImportProps {
  replacing: boolean
  onClose: () => void
  onImport: (lines: BidLine[]) => void
}

export function ImportQuote({ replacing, onClose, onImport }: ImportProps) {
  const text = useBilingualText()
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<QuoteImport>()
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const selection = useRef(0)

  function cancel() {
    selection.current++
    onClose()
  }

  async function select(file: File | null) {
    const current = ++selection.current
    setFile(file)
    setPreview(undefined)
    setReading(false)
    setError('')
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 1024 * 1024) {
      setError(text('请选择不超过 1 MB 的 .xlsx 文件。', 'Choose an .xlsx file up to 1 MB.'))
      return
    }
    setReading(true)
    try {
      const [{ parseQuoteWorkbook }, buffer] = await Promise.all([import('../model/quoteWorkbook'), file.arrayBuffer()])
      if (current !== selection.current) return
      try {
        setPreview(parseQuoteWorkbook(new Uint8Array(buffer), text))
      } catch (reason) {
        if (!(reason instanceof Error)) throw reason
        setError(reason.message)
      }
    } catch {
      if (current === selection.current) setError(text('读取失败，请重新选择文件。', 'Could not read the file. Choose it again.'))
    } finally {
      if (current === selection.current) setReading(false)
    }
  }

  return <DraggableModal opened title={text('导入合同清单', 'Import contract list')} size="68rem" onClose={cancel}>
    <Stack gap="md">
      <FileInput label={text('合同产品清单', 'Contract product list')} placeholder={text('选择 .xlsx 文件（最多 1 MB）', 'Choose an .xlsx file (up to 1 MB)')}
        description={text('使用「05_合同产品清单」的 9 列模板，最多 100 条计价物料。文件仅在本机读取，不上传或保存为附件。',
          'Use the nine-column 05_合同产品清单 template with up to 100 priced items. The file stays on this device and is not attached.')}
        required accept=".xlsx" value={file} onChange={select} error={error || undefined}
        clearable clearButtonProps={{ 'aria-label': text('清除文件', 'Clear file') }} />
      <Text size="sm">{text('清单中的「单价」为深信服给我司的含税采购价，导入后填入「采购单价」，「报价单价」留空；保留产品配置说明与合同链。',
        'Sangfor’s tax-inclusive price sets only the purchase unit price. Quote unit prices stay blank. Configuration notes and the contract chain are kept.')}</Text>
      {reading && <Text role="status" size="sm">{text('正在读取合同清单…', 'Reading contract list…')}</Text>}
      {preview && <Stack gap="xs">
        <Group justify="space-between" role="status" wrap="wrap">
          <Text size="sm" fw={600}>{preview.sheetName} · {text(`${preview.groupCount} 个产品组，${preview.lines.length} 条物料`,
            `${preview.groupCount} product groups, ${preview.lines.length} items`)}</Text>
          <Text size="sm" fw={600}>{text(`采购合计 ${formatMoney(preview.total)}`, `Purchase total ${formatMoney(preview.total)}`)}</Text>
        </Group>
        {preview.noteCount > 0 && <Text size="sm" c="dimmed">{text(`已将 ${preview.noteCount} 条组内说明或非计价服务合并到各组首条物料的备注中。`,
          `${preview.noteCount} group notes or unpriced services are included in the first item remark of each group.`)}</Text>}
        {preview.inferredKeys.size > 0 && <Text size="sm">{text(
          `${preview.inferredKeys.size} 条物料缺少数量和单位，已按采购小计除以采购单价推算数量，单位暂用「项」。请核对。`,
          `For ${preview.inferredKeys.size} items, quantity was inferred from purchase subtotal divided by purchase unit price and the unit set to 项. Please check.`)}</Text>}
        <Box mah="36vh" style={{ overflow: 'auto' }} tabIndex={0} role="region" aria-label={text('预览明细', 'Preview items')}>
          <BusinessTable aria-label={text('合同清单导入预览', 'Contract list import preview')} layout="fixed" stickyHeader tabularNums
            horizontalSpacing="sm" verticalSpacing="xs" style={{ whiteSpace: 'pre-wrap' }}>
            <Table.Thead><Table.Tr>
              <Table.Th scope="col" w="19%">{text('产品组', 'Product group')}</Table.Th>
              <Table.Th scope="col" w="21%">{text('物料名称', 'Item')}</Table.Th>
              <Table.Th scope="col">{text('产品说明与备注', 'Description and remarks')}</Table.Th>
              <Table.Th scope="col" w="8rem" ta="end">{text('数量', 'Quantity')}</Table.Th>
              <Table.Th scope="col" w="6rem" ta="end">{text('税率', 'Tax rate')}</Table.Th>
              <Table.Th scope="col" w="10rem" ta="end">{text('采购单价', 'Purchase unit price')}</Table.Th>
            </Table.Tr></Table.Thead>
            <Table.Tbody>{preview.lines.map(line => <Table.Tr key={line.key}>
              <Table.Td>{line.groupKey} · {line.product}</Table.Td>
              <Table.Td>{line.name}</Table.Td>
              <Table.Td>
                {line.specification || (!line.remark && '—')}
                {line.remark && <Text size="sm" c="dimmed">{text('备注：', 'Remark: ')}{line.remark}</Text>}
              </Table.Td>
              <Table.Td ta="end">{line.quantity} {line.unit}
                {preview.inferredKeys.has(line.key) && <Text size="xs" c="dimmed">{text('推算', 'Inferred')}</Text>}
              </Table.Td>
              <Table.Td ta="end">{line.taxRate || '—'}</Table.Td>
              <Table.Td ta="end" fw={600}>{formatMoney(Number(line.costPrice))}</Table.Td>
            </Table.Tr>)}</Table.Tbody>
          </BusinessTable>
        </Box>
        <Text size="sm" fw={600}>
          {text('导入后请逐组选择产品分类；原厂折扣率可在「计价方式与分类汇总」按三类记录（0.001 至 1，最多三位小数，默认 1 表示不打折，仅作记录，不参与计算）。',
            'Choose a category for each group. Vendor discount rates (0.001–1, up to three decimals; 1 means no discount) can be recorded in Pricing and category summary for reference only.')}
          {preview.groupCount > 1 && text('无需展开物料，选好后自动定位到下一组。',
            ' Focus moves to the next uncategorized group without expanding the items.')}
        </Text>
        <Text size="sm">{text('默认使用分项折扣报价，可按目标毛利率测算报价单价或直接手填，也可切换为分项总价报价或总价报价。',
          'In the default discount mode, calculate quote unit prices from a target margin or enter them manually. You can also quote by category subtotal or project total.')}</Text>
      </Stack>}
      {replacing && <Alert color="orange">{text('确认后将替换当前全部明细，包括未保存的修改。',
        'Confirming replaces all current items, including unsaved changes.')}</Alert>}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={cancel}
        submitLabel={replacing ? text('确认替换明细', 'Replace items') : text('确认导入', 'Import')}
        submitColor={replacing ? 'orange' : undefined} submitDisabled={!preview || reading} saving={reading}
        onSubmitClick={() => { if (preview && !reading) onImport(preview.lines) }} />
    </Stack>
  </DraggableModal>
}
