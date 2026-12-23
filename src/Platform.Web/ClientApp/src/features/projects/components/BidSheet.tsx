import { Button, Group, Stack, Table, Text, Textarea, TextInput, Title } from '@mantine/core'
import { mdiDeleteOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState, type ReactNode } from 'react'
import { AppSelect } from '@Shared/ui/AppSelect'
import { BusinessTable, RecordDialog } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { FormActions } from '@Shared/ui/FormActions'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { newBidLine, type BidDraft, type BidReport } from '../model/bidDraft'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { computeQuoteLineAmount } from '../model/quoteMath'
import { formatDateTime } from '@Shared/utils/businessDate'
import { formatMoney } from '@Shared/utils/currency'
import type { PriceSheet, ProjectDetail, ProjectQuote, QuoteLine } from '../api/projectApi'
import styles from './BidDesk.module.css'

interface BidEditor {
  draft: BidDraft
  report: BidReport
  attempted: boolean
  change: (next: BidDraft) => void
}

interface SheetProps {
  project: ProjectDetail
  quote: ProjectQuote
  editor?: BidEditor
}

function SheetHeader({ project, quote }: SheetProps) {
  const text = useBilingualText()
  const submitted = quote.status !== 'draft'
  return (
    <dl className={styles.facts}>
      <div>
        <dt>{submitted ? text('提交时项目名称', 'Project at submission') : text('项目名称', 'Project')}</dt>
        <dd>{submitted ? quote.projectName : project.name}</dd>
      </div>
      <div>
        <dt>{text('客户', 'Customer')}</dt>
        <dd>{submitted ? quote.customerName : project.customerName}</dd>
      </div>
      {submitted ? (
        <>
          <div>
            <dt>{text('提交人', 'Submitted by')}</dt>
            <dd>{quote.submittedByName}</dd>
          </div>
          <div>
            <dt>{text('提交时间', 'Submitted at')}</dt>
            <dd>{formatDateTime(quote.submittedAt)}</dd>
          </div>
        </>
      ) : (
        <div>
          <dt>{text('负责销售', 'Sales owner')}</dt>
          <dd>{project.ownerName}</dd>
        </div>
      )}
    </dl>
  )
}

function RemoveBidLine({ editor, label: itemLabel }: { editor: BidEditor; label: string }) {
  const text = useBilingualText()
  const [opened, setOpened] = useState(false)
  const [key, setKey] = useState<string | null>(null)
  const { lines } = editor.draft
  const selected = lines.find((line) => String(line.key) === key)
  const label = text('删除明细', 'Remove item')
  const close = () => { setOpened(false); setKey(null) }
  return <>
    <Button type="button" variant="subtle" color="red" aria-haspopup="dialog" disabled={!lines.length}
      leftSection={<Icon path={mdiDeleteOutline} size={0.8} aria-hidden="true" />} onClick={() => setOpened(true)}>{label}</Button>
    {opened && <RecordDialog title={label} onClose={close} size="md">
      <AppSelect searchable label={itemLabel} value={key} onChange={setKey}
        data={lines.map((line, index) => ({ value: String(line.key), label: `${index + 1} · ${line.name || '—'}` }))} />
      {selected && <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{selected.specification || '—'}</Text>}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={close} submitLabel={label} submitColor="red"
        submitDisabled={!selected} onSubmitClick={() => {
          if (!selected) return
          editor.change({ ...editor.draft, lines: lines.filter((line) => line.key !== selected.key) })
          close()
        }} />
    </RecordDialog>}
  </>
}

interface PriceSheetProps {
  sheet: PriceSheet
  kind: 'quote' | 'cost'
  editor?: BidEditor
  children?: ReactNode
}

function BidItems({ sheet, kind, editor }: PriceSheetProps) {
  const text = useBilingualText()
  const body = useRef<HTMLTableSectionElement>(null)
  const lines = editor?.draft.lines ?? sheet.lines
  const cost = kind === 'cost'
  const total = editor ? editor.report.total : (cost || lines.length ? sheet.total : null)
  const totalError = editor?.attempted && editor.report.totalError
  const columns = [
    { field: 'name', title: text('产品名称', 'Product') },
    { field: 'specification', title: text('规格说明', 'Specification') },
    { field: 'quantity', title: text('数量', 'Quantity') },
    { field: 'unit', title: text('单位', 'Unit') },
    { field: 'unitPrice', title: text('含税单价', 'Unit price incl. tax') },
  ] as const
  const amountLabel = text('含税小计', 'Subtotal incl. tax')

  function addLine() {
    if (!editor || editor.draft.lines.length >= 100) return
    const { draft } = editor
    const key = (draft.lines.at(-1)?.key ?? -1) + 1
    editor.change({ ...draft, lines: [...draft.lines, newBidLine(key)] })
    requestAnimationFrame(() => body.current?.querySelector<HTMLInputElement>('tr:last-child input')?.focus())
  }

  function update(index: number, field: keyof QuoteLine, value: string) {
    if (!editor) return
    const next = editor.draft.lines.map((line, i) => i === index ? { ...line, [field]: value } : line)
    editor.change({ ...editor.draft, lines: next })
  }

  function cell(index: number, field: keyof QuoteLine, title: string) {
    if (!editor) {
      const line = sheet.lines[index]
      if (field === 'unitPrice') return formatMoney(line.unitPrice)
      return line[field] === '' ? '—' : line[field]
    }
    const error = editor.attempted ? editor.report.rows[index].errors[field] : undefined
    const props = {
      'aria-label': text(`第 ${index + 1} 行${title}`, `Line ${index + 1}: ${title}`),
      'data-bid-invalid': error ? true : undefined,
      value: editor.draft.lines[index][field],
      error,
    }
    if (field === 'specification') {
      return <Textarea {...props} autosize minRows={1} maxRows={6}
        onChange={(event) => update(index, field, event.currentTarget.value)} />
    }
    const numeric = field === 'quantity' || field === 'unitPrice'
    return (
      <TextInput {...props} required inputMode={numeric ? 'decimal' : 'text'}
        classNames={numeric ? { input: styles.numeric, error: styles.fieldError } : undefined}
        onChange={(event) => update(index, field, event.currentTarget.value)} />
    )
  }

  return (
    <Stack gap="xs">
      {!cost && <Group gap="sm">
        <Title order={2} fz="var(--app-section-title-size)">{text('报价明细', 'Quote items')}</Title>
        <Text size="sm" c="dimmed">{editor ? `${lines.length} / 100` : text(`共 ${lines.length} 项`, `${lines.length} items`)}</Text>
      </Group>}
      <div className={`${table.wide} ${styles.items}`}>
        <BusinessTable aria-label={cost ? text('成本明细', 'Cost items') : text('报价明细', 'Quote items')} layout="fixed" tabularNums className={styles.ledger}
          data-editing={editor ? true : undefined} {...(editor && { horizontalSpacing: 6, verticalSpacing: 'xs' })}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th scope="col" w="4rem" ta="center" aria-label={text('序号', 'Line')}>#</Table.Th>
              {columns.map(({ field, title }) => (
                <Table.Th scope="col" key={field} data-field={field}>
                  {title}{editor && field !== 'specification' && <span aria-hidden="true" className={styles.required}> *</span>}
                </Table.Th>
              ))}
              <Table.Th scope="col" data-field="amount">{amountLabel}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody ref={body}>
            {lines.map((_, index) => {
              const saved = sheet.lines[index]
              const amount = editor ? editor.report.rows[index].amount : computeQuoteLineAmount(saved.quantity, saved.unitPrice)
              return (
                <Table.Tr key={editor?.draft.lines[index].key ?? index}>
                  <Table.Td className={styles.index} ta="center">{String(index + 1).padStart(2, '0')}</Table.Td>
                  {columns.map(({ field, title }) => (
                    <Table.Td key={field} data-field={field} data-label={title}>
                      {cell(index, field, title)}
                    </Table.Td>
                  ))}
                  <Table.Td data-field="amount" data-label={amountLabel}>
                    <span className={styles.amount}>{amount === null ? '—' : formatMoney(amount)}</span>
                  </Table.Td>
                </Table.Tr>
              )
            })}
          </Table.Tbody>
        </BusinessTable>
      </div>
      {!editor && !lines.length && <Empty appearance="compact" description={cost ? text('暂无成本明细', 'No costs yet') : text('暂无报价明细', 'No items yet')} />}
      <Group gap="sm" className={styles.sheetFooter}>
        {editor && <Group gap="sm">
          <Button type="button" variant="subtle" leftSection={<Icon path={mdiPlus} size={0.8} aria-hidden="true" />}
            disabled={lines.length >= 100} onClick={addLine} data-bid-invalid={editor.attempted && !lines.length ? true : undefined}>
            {text('添加明细', 'Add item')}
          </Button>
          <RemoveBidLine editor={editor} label={cost ? text('成本明细', 'Cost item') : text('报价明细', 'Quote item')} />
          {cost && <Text size="xs" c="dimmed">{lines.length} / 100</Text>}
          {editor.attempted && editor.report.countError && <Text size="sm" c="red" role="alert">{editor.report.countError}</Text>}
        </Group>}
        <div className={styles.total} aria-live="polite" aria-atomic="true">
          <Text size="sm" c="dimmed" fw={500}>
            {cost ? text('成本合计（含税）', 'Total cost incl. tax') :
              editor ? text('本次合计（含税）', 'Current total incl. tax') : text('报价合计（含税）', 'Total incl. tax')}
          </Text>
          <Text component="output" data-empty={total === null}>{total === null ? '—' : formatMoney(total)}</Text>
          {totalError && <Text size="sm" c="red" role="alert" tabIndex={-1} data-bid-invalid>{totalError}</Text>}
        </div>
      </Group>
    </Stack>
  )
}

export function BidSheet({ project, quote, editor }: SheetProps) {
  return <PriceSheetBody sheet={quote} kind="quote" editor={editor}>
    <SheetHeader project={project} quote={quote} />
  </PriceSheetBody>
}

export function PriceSheetBody({ sheet, kind, editor, children }: PriceSheetProps) {
  const text = useBilingualText()
  const cost = kind === 'cost'
  const noteError = editor?.attempted ? editor.report.noteError : undefined
  const noteLabel = cost ? text('成本说明', 'Cost notes') : text('报价说明', 'Quote notes')
  return (
    <Stack gap="lg">
      {children}
      <BidItems sheet={sheet} kind={kind} editor={editor} />
      <Stack gap="xs">
        <Title order={2} fz="var(--app-section-title-size)">{noteLabel}</Title>
        {editor ? <Textarea aria-label={noteLabel} autosize minRows={2} maxRows={10} value={editor.draft.note}
          error={noteError} data-bid-invalid={noteError ? true : undefined}
          onChange={(event) => editor.change({ ...editor.draft, note: event.currentTarget.value })} />
          : <Text size="sm" className={styles.prose}>{sheet.note || '—'}</Text>}
      </Stack>
    </Stack>
  )
}
