import { ActionIcon, Anchor, Badge, Button, Group, Stack, Table, Text, Textarea, TextInput, Title, Tooltip } from '@mantine/core'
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
import type { PricingMode } from '../api/projectApi'
import { categories, categoryLabel, type BidLine, type BidReport } from '../model/bidDraft'
import styles from './QuoteProducts.module.css'

interface QuoteProductsProps {
  lines: BidLine[]
  rows: BidReport['rows']
  pricingMode: PricingMode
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

export function QuoteProducts({ lines, rows, pricingMode, attempted, onChange, onImport }: QuoteProductsProps) {
  const text = useBilingualText()
  const root = useRef<HTMLDivElement>(null)
  const [addedGroup, setAddedGroup] = useState<number>()
  const manualPrice = pricingMode === 'discount'
  const groups: Item[][] = []
  lines.forEach((line, index) => {
    const last = groups.at(-1)
    const item = { line, row: rows[index], index }
    if (last && last[0].line.groupKey === line.groupKey) last.push(item)
    else groups.push([item])
  })
  const pending = groups.map(([first]) => first).filter(({ line }) => !line.category)
  const countError = !!onChange && attempted && (!lines.length || lines.length > limit)
  const title = text('产品明细', 'Product items')

  function focusCategory(groupKey: number) {
    requestAnimationFrame(() => {
      const input = root.current?.querySelector<HTMLInputElement>(`[data-category-key="${groupKey}"]`)
      input?.focus({ preventScroll: true })
      input?.scrollIntoView({ block: 'nearest' })
    })
  }

  function focusNextCategory(start: number) {
    const next = pending.find(item => item.index > start)
    if (next) focusCategory(next.line.groupKey)
  }

  function jumpToPricing() {
    const target = document.getElementById('quote-pricing')
    target?.scrollIntoView({ block: 'start' })
    target?.querySelector<HTMLInputElement>('input[inputmode="decimal"]')?.focus({ preventScroll: true })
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
      <Button type="button" className={geometry.toolbar} variant="default" aria-haspopup="dialog" disabled={!onImport}
        leftSection={<Icon path={mdiUploadOutline} size={0.85} aria-hidden />} onClick={onImport}>
        {text('导入合同清单', 'Import contract items')}
      </Button>
      <Button type="button" className={geometry.toolbar} variant={lines.length ? 'light' : 'filled'}
        disabled={lines.length >= limit} onClick={() => addProduct()}
        data-bid-invalid={countError && !lines.length ? true : undefined} leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />}>
        {text('新增产品', 'Add product')}
      </Button>
    </>}>
      <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
      <Text size="sm" c="dimmed">
        {text(`${groups.length} 组产品 · ${lines.length} 条物料`, `${groups.length} groups · ${lines.length} items`)}{onChange && ` / ${limit}`}
      </Text>
      {onChange && pending.length > 0 && <Group gap="xs">
        <Badge color="orange" variant="light">{text(`${pending.length} 组待选分类`, `${pending.length} uncategorized`)}</Badge>
        <Anchor component="button" type="button" size="sm" onClick={() => focusCategory(pending[0].line.groupKey)}>
          {text('定位待选分类', 'Go to first')}
        </Anchor>
      </Group>}
    </WorkspaceToolbar>
    {countError && <Text size="sm" c="red" role="alert" tabIndex={-1} data-bid-invalid={lines.length > limit || undefined}>
      {text('请添加 1 至 100 条物料', 'Enter 1 to 100 items.')}
    </Text>}
    {onChange && lines.length > 0 && <Group gap="xs" wrap="wrap">
      <Text size="sm" c="dimmed">
        {text('金额均含税。采购单价填写原厂实际供货价。', 'All amounts include tax. Purchase unit price is the actual vendor price to us.')}
        {manualPrice
          ? text('销售单价可手填，也可在下方按目标毛利率测算。', ' Enter quote unit prices here or calculate them by target margin below.')
          : pricingMode === 'categoryTotal'
            ? text('销售单价按分类总价分摊。', ' Quote unit prices are allocated from category totals below.')
            : text('销售单价按整单总价分摊。', ' Quote unit prices are allocated from the project total below.')}
      </Text>
      {!manualPrice && <Anchor component="button" type="button" size="sm" onClick={jumpToPricing}>
        {text('调整计价', 'Adjust pricing')}
      </Anchor>}
    </Group>}
    {!lines.length && <Empty appearance="compact" description={onChange
      ? text('暂无产品明细，请新增产品或导入合同清单', 'No product items yet. Add a product or import a contract sheet.')
      : text('暂无产品明细', 'No product items yet.')} />}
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
  Pick<QuoteProductsProps, 'lines' | 'attempted' | 'onChange'> & {
    items: Item[]; number: number; initiallyOpen: boolean; manualPrice: boolean; onCopy: () => void; onClassified: (start: number) => void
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
  const categoryTitle = text(`第 ${number} 组产品分类`, `Product ${number}: category`)
  const toggle = open ? text(`收起第 ${number} 组物料`, `Collapse items for product ${number}`)
    : text(`展开第 ${number} 组物料`, `Expand items for product ${number}`)
  const removeLabel = text('删除物料', 'Remove item')
  const copyLabel = text('复制产品', 'Copy product')
  const canCopy = lines.length + items.length <= limit
  const fields = [
    ['name', text('物料名称', 'Item name')],
    ['quantity', text('数量', 'Quantity')],
    ['unit', text('单位', 'Unit')],
    ['costPrice', text('采购单价', 'Purchase unit price')],
  ] as const
  const costLabel = text('采购小计', 'Purchase subtotal')
  const unitPriceLabel = text('销售单价', 'Sales unit price')
  const amountLabel = text('销售小计', 'Sales subtotal')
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
        <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>{text(`${items.length} 项`, `${items.length} items`)}</Text>
      </Group>
      {onChange ? <AppSelect className={styles.category} label={text('产品分类', 'Category')} aria-label={categoryTitle}
        required allowDeselect={false} data-category-key={groupKey}
        placeholder={text('请选择分类', 'Choose category')} value={category || null} onChange={changeCategory}
        data={categories.map(value => ({ value, label: categoryLabel(value, text) }))}
        error={categoryError} data-bid-invalid={categoryError ? true : undefined} />
        : <Badge size="md" variant="light" color="gray" w="fit-content">{category ? categoryLabel(category, text) : '—'}</Badge>}
      <dl className={styles.totals}>
        <div><dt>{text('采购合计', 'Purchase total')}</dt><dd>{subtotal(items, 'cost')}</dd></div>
        <div><dt>{text('报价合计', 'Quote total')}</dt><dd>{subtotal(items, 'amount')}</dd></div>
      </dl>
      <Group gap="xs" justify="flex-end" className={styles.options}>
        {hasDetails && <Button type="button" variant="light" size="compact-sm" aria-expanded={open && details} disabled={invalidDetails}
          leftSection={<Icon path={open && details ? mdiChevronDown : mdiChevronRight} size={0.75} aria-hidden />}
          onClick={() => { setOpen(true); setDetails(!open || !details) }}>
          {text('规格、税率、备注', 'Specs, tax & notes')}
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
            <Table.Th scope="col" data-field="cost" ta="end">{costLabel}</Table.Th>
            <Table.Th scope="col" data-field="unitPrice" ta="end">{unitPriceLabel}{canEditPrice && requiredMark}</Table.Th>
            <Table.Th scope="col" data-field="amount" ta="end">{amountLabel}</Table.Th>
          </Table.Tr></Table.Thead>
          <Table.Tbody ref={body}>
            {items.map(item => <Fragment key={item.line.key}>
              <Table.Tr>
                <Table.Td ta="center" c="dimmed" data-label={text('序号', 'Line')}>{item.index + 1}</Table.Td>
                {fields.map(([field, title]) => <Table.Td key={field} data-field={field} data-label={title}>
                  {fieldValue(item, field, title)}
                </Table.Td>)}
                <Table.Td data-field="cost" data-label={costLabel} ta="end">{money(item.row.cost)}</Table.Td>
                <Table.Td data-field="unitPrice" data-label={unitPriceLabel} ta="end">
                  {canEditPrice ? fieldValue(item, 'unitPrice', unitPriceLabel) : money(item.row.unitPrice)}
                </Table.Td>
                <Table.Td data-field="amount" data-label={amountLabel} ta="end">{money(item.row.amount)}</Table.Td>
              </Table.Tr>
              {details && hasDetails && <Table.Tr>
                <Table.Td colSpan={8}>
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
