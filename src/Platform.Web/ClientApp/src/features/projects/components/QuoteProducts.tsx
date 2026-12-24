import { ActionIcon, Button, Group, Stack, Table, Text, Textarea, TextInput, Title, Tooltip } from '@mantine/core'
import { mdiChevronDown, mdiChevronRight, mdiContentCopy, mdiDeleteOutline, mdiPlus, mdiUploadOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Fragment, useId, useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import geometry from '@Shared/styles/FieldGeometry.module.css'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { AppSelect } from '@Shared/ui/AppSelect'
import { BusinessTable, RecordDialog } from '@Shared/ui/BusinessTable'
import { ConfirmRowAction } from '@Shared/ui/ConfirmRowAction'
import { Empty } from '@Shared/ui/Empty'
import { FormActions } from '@Shared/ui/FormActions'
import { formatMoney } from '@Shared/utils/currency'
import { categories, categoryLabel, type BidLine, type BidReport } from '../model/bidDraft'
import styles from './QuoteProducts.module.css'

interface QuoteProductsProps {
  lines: BidLine[]
  rows: BidReport['rows']
  manualPrice: boolean
  attempted: boolean
  onChange?: (lines: BidLine[]) => void
  onImport?: () => void
}

type Item = { line: BidLine; row: BidReport['rows'][number]; index: number }
const limit = 100

// Allocate from gaps: an imported group may already use the largest valid identifier.
function freeKey(used: Set<number>) {
  let key = 1
  while (used.has(key)) key++
  used.add(key)
  return key
}

function blankLine(key: number, groupKey: number, product = '', category: BidLine['category'] = ''): BidLine {
  return { key, groupKey, product, category, name: '', quantity: '1', unit: '', costPrice: '', unitPrice: '',
    specification: '', taxRate: '', remark: '' }
}

function money(value: number | null) {
  return value !== null && Number.isFinite(value) ? formatMoney(value) : '—'
}

function subtotal(items: Item[], field: 'amount' | 'cost') {
  let cents = 0
  for (const { row } of items) {
    const value = row[field]
    if (value === null || !Number.isFinite(value)) return '—'
    cents += Math.round(value * 100)
  }
  return formatMoney(cents / 100)
}

export function QuoteProducts({ lines, rows, manualPrice, attempted, onChange, onImport }: QuoteProductsProps) {
  const text = useBilingualText()
  const root = useRef<HTMLDivElement>(null)
  const [addedGroup, setAddedGroup] = useState<number>()
  const groups: Item[][] = []
  lines.forEach((line, index) => {
    const last = groups.at(-1)
    const item = { line, row: rows[index], index }
    if (last && last[0].line.groupKey === line.groupKey) last.push(item)
    else groups.push([item])
  })
  const pending = groups.map(([first]) => first).filter(({ line }) => !line.category)
  const countError = !!onChange && attempted && (!lines.length || lines.length > limit)
  const title = text('产品配置', 'Product configuration')

  function focusNextCategory(start: number) {
    const next = pending.find(item => item.index > start)
    if (!next) return
    requestAnimationFrame(() => {
      const input = root.current?.querySelector<HTMLInputElement>(`[data-category-key="${next.line.groupKey}"]`)
      input?.focus({ preventScroll: true })
      input?.scrollIntoView({ block: 'nearest' })
    })
  }

  function addProduct(source?: Item[]) {
    if (!onChange || lines.length + (source?.length ?? 1) > limit) return
    const groupKey = freeKey(new Set(lines.map(line => line.groupKey)))
    const keys = new Set(lines.map(line => line.key))
    const inserted = source ? source.map(({ line }) => ({ ...line, groupKey, key: freeKey(keys) }))
      : [blankLine(freeKey(keys), groupKey)]
    const position = source ? source[0].index + source.length : lines.length
    setAddedGroup(groupKey)
    onChange(lines.toSpliced(position, 0, ...inserted))
    requestAnimationFrame(() => {
      const input = root.current?.querySelector<HTMLTextAreaElement>(`[data-product-key="${groupKey}"]`)
      input?.focus()
      input?.select()
    })
  }

  return <Stack ref={root} gap="xs" className={styles.products} role="region" aria-label={title}>
    <WorkspaceToolbar actions={onChange && <>
      <Button type="button" className={geometry.toolbar} variant="light" aria-haspopup="dialog" disabled={!onImport}
        leftSection={<Icon path={mdiUploadOutline} size={0.85} aria-hidden />} onClick={onImport}>
        {text('导入合同清单', 'Import contract items')}
      </Button>
      <Button type="button" className={geometry.toolbar} disabled={lines.length >= limit} onClick={() => addProduct()}
        data-bid-invalid={countError && !lines.length ? true : undefined} leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />}>
        {text('新增产品', 'Add product')}
      </Button>
    </>}>
      <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
      <Text size="sm" c="dimmed">
        {text(`${groups.length} 组产品 · 物料 ${lines.length}`, `Products: ${groups.length} · Items: ${lines.length}`)}{onChange && ` / ${limit}`}
      </Text>
      {onChange && pending.length > 0 && <Text size="sm" c="dimmed">
        {text(`${pending.length} 组待选类别`, `Uncategorized groups: ${pending.length}`)}
      </Text>}
    </WorkspaceToolbar>
    {countError && <Text size="sm" c="red" role="alert" tabIndex={-1} data-bid-invalid={lines.length > limit || undefined}>
      {text('请添加 1 至 100 条物料', 'Enter 1 to 100 items.')}
    </Text>}
    {onChange && lines.length > 0 && <Text size="sm" c="dimmed">
      {text('原厂单价是我司的含税采购单价。原厂原价 = 原厂单价 ÷ 所属类别的原厂折扣系数。',
        'Vendor unit price is our tax-inclusive cost. Vendor list price = unit cost ÷ category discount factor.')}
      {manualPrice ? text('可按目标毛利率计算我司报价单价，也可手填。', ' Calculate our unit price from the target margin or enter it manually.')
        : text('我司报价单价由总价分摊得出。', ' Our unit price is allocated from the total.')}
    </Text>}
    {!lines.length && <Empty appearance="compact" description={text('暂无产品', 'No products yet')} />}
    {groups.map((items, index) => {
      const { groupKey, category } = items[0].line
      // Keep the selectors together for an unclassified batch, without hiding a newly added product.
      const openFirst = index === 0 && (!onChange || groups.length === 1 || !!category)
      return <ProductGroup key={groupKey} items={items} number={index + 1} initiallyOpen={openFirst || groupKey === addedGroup}
        lines={lines} manualPrice={manualPrice} attempted={attempted} onChange={onChange}
        onCopy={() => addProduct(items)} onClassified={focusNextCategory} />
    })}
  </Stack>
}

function ProductGroup({ items, number, initiallyOpen, lines, manualPrice, attempted, onChange, onCopy, onClassified }:
  Pick<QuoteProductsProps, 'lines' | 'manualPrice' | 'attempted' | 'onChange'> & {
    items: Item[]; number: number; initiallyOpen: boolean; onCopy: () => void; onClassified: (start: number) => void
  }) {
  const text = useBilingualText()
  const id = useId()
  const body = useRef<HTMLTableSectionElement>(null)
  const [open, setOpen] = useState(initiallyOpen)
  const [details, setDetails] = useState(false)
  const [removing, setRemoving] = useState<string | null>()
  const selected = items.find(({ line }) => String(line.key) === removing)
  const { product, groupKey, category } = items[0].line
  const start = items[0].index
  const groupLabel = text(`第 ${number} 组产品`, `Product ${number}`)
  const categoryTitle = text(`第 ${number} 组产品类别`, `Product ${number}: category`)
  const toggle = open ? text(`收起第 ${number} 组物料`, `Collapse items for product ${number}`)
    : text(`展开第 ${number} 组物料`, `Expand items for product ${number}`)
  const removeLabel = text('删除物料', 'Remove item')
  const copyLabel = text('复制产品', 'Copy product')
  const canCopy = lines.length + items.length <= limit
  const fields = [
    ['name', text('物料名称', 'Item name')], ['quantity', text('数量', 'Quantity')], ['unit', text('单位', 'Unit')],
    ['costPrice', text('原厂单价', 'Vendor unit price')],
  ] as const
  const prices = [
    ['listPrice', text('原厂原价', 'Vendor list price')], ['unitPrice', text('我司报价单价', 'Our unit price')],
    ['cost', text('采购小计', 'Purchase subtotal')], ['amount', text('我司报价小计', 'Our quote subtotal')],
  ] as const
  const canEditPrice = !!onChange && manualPrice
  const requiredMark = onChange && <span aria-hidden className={styles.required}> *</span>
  const extra = [
    ['specification', text('规格说明', 'Specification')], ['taxRate', text('税率', 'Tax rate')], ['remark', text('备注', 'Notes')],
  ] as const
  const showErrors = !!onChange && attempted
  const errors = showErrors ? items.map(({ row }) => row.errors) : []
  const productError = [...new Set(errors.flatMap(error => [error.product, error.groupKey, error.key]).filter(Boolean))].join('；')
  const categoryError = errors.find(error => error.category)?.category
  // Imported items have no sales price yet. Keep batch classification accessible before pricing.
  const needsExpansion = items.some(({ line, row }) => Object.entries(row.errors).some(([field, error]) =>
    error && field !== 'category' && !(field === 'unitPrice' && !category && !line.unitPrice.trim())))
  const invalid = showErrors && needsExpansion
  const invalidDetails = errors.some(error => extra.some(([field]) => error[field]))
  const hasDetails = !!onChange || items.some(({ line }) => extra.some(([field]) => line[field]))
  // Keep revealed inputs mounted when the last keystroke clears the error.
  if (invalid && !open) setOpen(true)
  if (invalidDetails && !details) setDetails(true)

  function replace(next: BidLine[]) {
    onChange?.(lines.toSpliced(start, items.length, ...next))
  }

  function changeCategory(value: string | null) {
    const next = categories.find(item => item === value)
    if (!next) return
    replace(items.map(({ line }) => ({ ...line, category: next })))
    if (!category && !needsExpansion) onClassified(start)
  }

  function addItem() {
    if (!onChange || lines.length >= limit) return
    const line = blankLine(freeKey(new Set(lines.map(item => item.key))), groupKey, product, category)
    onChange(lines.toSpliced(start + items.length, 0, line))
    requestAnimationFrame(() => body.current?.querySelector<HTMLTextAreaElement>(`[data-item-key="${line.key}"]`)?.focus())
  }

  type InputField = (typeof fields | typeof extra)[number][0] | 'unitPrice'
  function fieldValue({ line, row, index }: Item, field: InputField, title: string, optional = false) {
    const value = line[field]
    if (!onChange) {
      if (field === 'costPrice') return money(value.trim() ? Number(value) : null)
      return optional ? <div><Text size="xs" c="dimmed">{title}</Text>{value || '—'}</div> : value || '—'
    }
    const error = showErrors ? row.errors[field] : undefined
    const props = {
      value, required: !optional, label: optional ? title : undefined, error,
      'data-bid-invalid': error ? true : undefined,
      'aria-label': text(`第 ${index + 1} 行${title}`, `Line ${index + 1}: ${title}`),
    }
    const change = (next: string) => onChange(lines.with(index, { ...line, [field]: next }))
    if (field === 'name' || field === 'specification' || field === 'remark') {
      return <Textarea {...props} autosize minRows={1} maxRows={6} data-item-key={field === 'name' ? line.key : undefined}
        onChange={event => change(event.currentTarget.value)} />
    }
    const numeric = field !== 'unit' && field !== 'taxRate'
    return <TextInput {...props} inputMode={numeric ? 'decimal' : 'text'} classNames={numeric ? { input: styles.numeric } : undefined}
      onChange={event => change(event.currentTarget.value)} />
  }

  return <div role="group" aria-label={groupLabel}>
    <div className={styles.summary}>
      <Group gap="xs" wrap="nowrap" miw={0}>
        <Tooltip label={invalid ? text('修正错误后可收起', 'Correct errors before collapsing') : toggle}>
          <ActionIcon type="button" variant="transparent" aria-label={toggle} aria-expanded={open} aria-controls={id}
            disabled={invalid} onClick={() => setOpen(!open)}>
            <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.9} aria-hidden />
          </ActionIcon>
        </Tooltip>
        {onChange && open ? <Textarea label={text('产品名称', 'Product name')} required autosize minRows={1} maxRows={5}
          aria-label={text(`第 ${number} 组产品名称`, `Product ${number}: name`)} data-product-key={groupKey}
          className={styles.product} value={product} error={productError || undefined} data-bid-invalid={productError ? true : undefined}
          onChange={event => replace(items.map(({ line }) => ({ ...line, product: event.currentTarget.value })))} />
          : <Text size="sm" fw={650} className={styles.product}>{product || groupLabel}</Text>}
        <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>{text(`${items.length} 项物料`, `${items.length} items`)}</Text>
      </Group>
      {onChange ? <AppSelect className={styles.category} label={categoryTitle} aria-label={categoryTitle}
        required allowDeselect={false} data-category-key={groupKey}
        placeholder={text('请选择类别', 'Choose category')} value={category || null} onChange={changeCategory}
        data={categories.map(value => ({ value, label: categoryLabel(value, text) }))}
        error={categoryError} data-bid-invalid={categoryError ? true : undefined} />
        : <Text size="sm" fw={500}>{category ? categoryLabel(category, text) : '—'}</Text>}
      <dl className={styles.totals}>
        <div><dt>{text('采购合计', 'Purchase total')}</dt><dd>{subtotal(items, 'cost')}</dd></div>
        <div><dt>{text('我司报价合计', 'Our quote total')}</dt><dd>{subtotal(items, 'amount')}</dd></div>
      </dl>
      <Group gap="xs" justify="flex-end" className={styles.options}>
        {hasDetails && <Button type="button" variant="light" size="compact-sm" aria-expanded={open && details} disabled={invalidDetails}
          leftSection={<Icon path={open && details ? mdiChevronDown : mdiChevronRight} size={0.75} aria-hidden />}
          onClick={() => { setOpen(true); setDetails(!open || !details) }}>
          {text('规格、税率、备注', 'Specs, tax and notes')}
        </Button>}
        {onChange && <>
          <Tooltip label={canCopy ? copyLabel : text('复制后将超过 100 条物料', 'Copying would exceed 100 items')}>
            <ActionIcon type="button" aria-label={copyLabel} disabled={!canCopy} onClick={onCopy}>
              <Icon path={mdiContentCopy} size={0.8} aria-hidden />
            </ActionIcon>
          </Tooltip>
          <ConfirmRowAction action="delete" label={text('删除产品', 'Delete product')} onConfirm={() => replace([])}
            message={text(`确定删除「${product || groupLabel}」和组内全部 ${items.length} 项物料？`,
              `Delete “${product || groupLabel}” and all ${items.length} items?`)} />
        </>}
      </Group>
    </div>
    <div id={id} hidden={!open}>
      {open && <div className={`${table.wide} ${styles.materials}`}>
        <BusinessTable layout="fixed" aria-label={text(`第 ${number} 组物料明细`, `Product ${number} items`)} tabularNums
          className={styles.ledger} horizontalSpacing={6} verticalSpacing={8} data-editing={onChange ? true : undefined}>
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" ta="center" w="4%" aria-label={text('序号', 'Line')}>#</Table.Th>
            {fields.map(([field, title]) => <Table.Th key={field} scope="col" data-field={field}>
              {title}{requiredMark}
            </Table.Th>)}
            {prices.map(([field, title]) => <Table.Th key={field} scope="col" data-field={field} ta="end">
              {title}{field === 'unitPrice' && canEditPrice && requiredMark}
            </Table.Th>)}
          </Table.Tr></Table.Thead>
          <Table.Tbody ref={body}>
            {items.map(item => <Fragment key={item.line.key}>
              <Table.Tr>
                <Table.Td ta="center" c="dimmed" data-label={text('序号', 'Line')}>{item.index + 1}</Table.Td>
                {fields.map(([field, title]) => <Table.Td key={field} data-field={field} data-label={title}>
                  {fieldValue(item, field, title)}
                </Table.Td>)}
                {prices.map(([field, title]) => <Table.Td key={field} data-field={field} data-label={title} ta="end">
                  {field === 'unitPrice' && canEditPrice ? fieldValue(item, field, title) : money(item.row[field])}
                </Table.Td>)}
              </Table.Tr>
              {details && hasDetails && <Table.Tr>
                <Table.Td colSpan={1 + fields.length + prices.length}>
                  <div className={styles.extras}>
                    {extra.map(([field, title]) => <Fragment key={field}>{fieldValue(item, field, title, true)}</Fragment>)}
                  </div>
                </Table.Td>
              </Table.Tr>}
            </Fragment>)}
          </Table.Tbody>
        </BusinessTable>
      </div>}
      {open && onChange && <Group gap="xs" py="xs">
        <Button type="button" variant="light" leftSection={<Icon path={mdiPlus} size={0.8} aria-hidden />}
          disabled={lines.length >= limit} onClick={addItem}>{text('添加物料', 'Add item')}</Button>
        <Button type="button" variant="light" color="red" aria-haspopup="dialog" onClick={() => setRemoving(null)}
          leftSection={<Icon path={mdiDeleteOutline} size={0.8} aria-hidden />}>{removeLabel}</Button>
      </Group>}
    </div>
    {onChange && removing !== undefined && <RecordDialog title={removeLabel} size="md" onClose={() => setRemoving(undefined)}>
      <Text size="sm" fw={600} className={styles.description}>{product || groupLabel}</Text>
      <AppSelect searchable label={text('物料', 'Item')} value={removing} onChange={setRemoving}
        data={items.map(({ line, index }) => ({ value: String(line.key), label: `${index + 1} · ${line.name || '—'}` }))} />
      {selected && <Text size="sm" className={styles.description}>{selected.line.specification || selected.line.name || '—'}</Text>}
      {items.length === 1 && <Text size="sm">{text('删除最后一项物料将同时删除该产品。', 'Removing the last item also removes this product.')}</Text>}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={() => setRemoving(undefined)} submitLabel={removeLabel}
        submitColor="red" submitDisabled={!selected} onSubmitClick={() => {
          if (!selected) return
          onChange(lines.toSpliced(selected.index, 1))
          setRemoving(undefined)
        }} />
    </RecordDialog>}
  </div>
}
