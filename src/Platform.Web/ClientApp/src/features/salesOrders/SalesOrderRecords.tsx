import { Alert, Badge, Button, Group, Stack, Table, Text, Title } from '@mantine/core'
import type { TFunction } from 'i18next'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import useSWR from 'swr'
import { Role } from '@Api'
import { usePermission } from '@App/session/useUser'
import { isForbiddenError, isNotFoundError, isUnauthorizedError } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import table from '@Shared/styles/ResponsiveTable.module.css'
import records from '@Shared/styles/Table.module.css'
import { BusinessTable, RecordDialog, TableTrigger, useRecordSelection } from '@Shared/ui/BusinessTable'
import { useDelayedFlag } from '@Shared/ui/PendingRegion'
import { formatDateTime } from '@Shared/utils/businessDate'
import { loadContract, loadOrder, orderUrl, type ContractFile, type OrderDetail, type OrderRow } from './salesOrdersApi'

// Group only the integer part; the CRM does not impose a currency or a fixed scale.
function amountText(amount: string | null) {
  return amount?.replace(/^-?\d+/, (integer) => integer.replace(/\B(?=(\d{3})+$)/g, ',')) ?? '—'
}

function contractSize(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let unit = 0
  while (bytes >= 1024) {
    bytes /= 1024
    unit++
  }
  return `${Number(bytes.toFixed(2))} ${units[unit]}`
}

function ContractDownload({ orderId, file, onError }: {
  orderId: string; file: ContractFile; onError: (error: unknown) => void
}) {
  const { t } = useTranslation()
  const request = useRef<AbortController | null>(null)
  const [state, setState] = useState<'idle' | 'pending' | 'failed' | 'missing'>('idle')
  const pending = state === 'pending'
  const loading = useDelayedFlag(pending)
  useLayoutEffect(() => () => request.current?.abort(), [])

  async function download() {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setState('pending')
    try {
      const blob = await loadContract(orderId, file, controller.signal)
      if (controller.signal.aborted) return
      const link = document.createElement('a')
      // The validated JSON name is already Unicode, not URL-encoded header text.
      link.download = file.name
      const url = URL.createObjectURL(blob)
      try {
        link.href = url
        link.click()
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      }
      setState('idle')
    } catch (error) {
      if (controller.signal.aborted) return
      if (isUnauthorizedError(error) || isForbiddenError(error)) return onError(error)
      setState(isNotFoundError(error) ? 'missing' : 'failed')
    } finally {
      request.current = null
    }
  }

  const label = t('salesOrders.download')
  return <Group gap="xs" wrap="nowrap" align="flex-start">
    <Stack gap={2} miw={0} flex={1}>
      <Text size="sm">{file.name}</Text>
      <Text size="xs" c="dimmed">{contractSize(file.size)}</Text>
      {state === 'missing' && <Text size="sm" c="orange" role="alert">{t('salesOrders.contractMissing')}</Text>}
      {state === 'failed' && <Text size="sm" c="red" role="alert">{t('salesOrders.downloadFailed')}</Text>}
    </Stack>
    {state !== 'missing' && <Button type="button" variant="light" size="compact-sm" flex="none"
      aria-label={`${label} ${file.name}`} aria-busy={pending} disabled={pending} loading={loading} onClick={download}>{label}</Button>}
  </Group>
}

function orderFields(detail: OrderDetail, t: TFunction, admin: boolean, onError: (error: unknown) => void) {
  const field = (key: string, value: string | null) => ({ label: t(`salesOrders.${key}`), value: value?.trim() ? value : '—' })
  const name = detail.name ? [field('name', detail.name)] : []
  const owner = field('owner', detail.ownerName)
  const amount = field('amount', amountText(detail.amount))
  const remark = field('remark', detail.remark)
  const state = [field('date', detail.orderDate), field('status', detail.status)]
  const currency = field('currency', detail.currency)
  const sync = [
    field('sourceId', detail.sourceId), field('modified', formatDateTime(detail.sourceModifiedAt)),
    field('synced', formatDateTime(detail.syncedAt)),
  ]
  const webFields = admin ? detail.webFields : null
  const files = admin ? detail.contractFiles : null
  const list = webFields?.contracts
  const contracts = {
    label: t('salesOrders.web.contracts'),
    value: files?.length ? <Stack gap="xs">{files.map((file) =>
      <ContractDownload key={`${detail.id}:${file.id}`} orderId={detail.id} file={file} onError={onError} />
    )}</Stack> : typeof list === 'string' && list.trim() ? <Stack gap={4}>
      <span>{list}</span>
      <Text size="xs" c="dimmed">{t('salesOrders.contractsNotSynced')}</Text>
    </Stack> : '—',
  }
  if (!webFields || !Object.keys(webFields).length) return { fields: [
    field('number', detail.number), ...name, field('customer', detail.customerName), field('project', detail.projectName),
    owner, ...state, amount, currency, ...(files?.length ? [contracts] : []), remark, ...sync,
  ] }

  // Only show the approved display strings, never arbitrary keys or links from the snapshot.
  const web = (key: string) => field(`web.${key}`, webFields[key])
  return { sections: [
    { title: t('salesOrders.sections.basic'), fields: [
      field('orderNumber', detail.number), field('projectName', detail.projectName), field('customerName', detail.customerName),
      web('manufacturerSales'), web('partnerName'), web('salesType'), web('companyName'), amount, web('purchaseCost'),
      owner, web('performanceDepartment'), web('marketingExpense'), web('usedMarketingExpense'), web('remainingMarketingExpense'),
      web('grossProfit'), web('grossMargin'), web('source'), web('recordType'), web('businessType'), web('invoiceRequired'),
      web('invoiceType'), web('invoiceEmail'), contracts, web('contractType'), web('profitCalculation'),
      web('targetGrossProfit'), remark, web('otherProfitRecovery'), web('warrantyDays'), web('industryScenario'),
    ] },
    { title: t('salesOrders.sections.warranty'), fields: [web('hasWarranty'), web('warrantyPeriod'), web('serviceDeadline')] },
    { title: t('salesOrders.sections.advance'), fields: [web('goldAdvanceBalance'), web('goldDeduction')] },
    { title: t('salesOrders.sections.other'), fields: [...name, ...state, currency, ...sync] },
  ] }
}

export function SalesOrderRecords({ items, onError }: { items: OrderRow[]; onError: (error: unknown) => void }) {
  const { t } = useTranslation()
  const { selected, select, close } = useRecordSelection(items)
  const customer = t('salesOrders.customer')
  const project = t('salesOrders.project')
  const owner = t('salesOrders.owner')
  const date = t('salesOrders.date')
  const status = t('salesOrders.status')
  const amount = t('salesOrders.amount')

  return <div className={table.wide}>
    <BusinessTable variant="clickable" aria-label={t('common.tab.sales_orders')} layout="fixed" tabularNums stickyHeader>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col">{t(items.some((item) => item.name) ? 'salesOrders.order' : 'salesOrders.number')}</Table.Th>
        <Table.Th scope="col" w="18%">{customer}</Table.Th>
        <Table.Th scope="col" w="16%">{project}</Table.Th>
        <Table.Th scope="col" w="10%">{owner}</Table.Th>
        <Table.Th scope="col" w="8rem">{date}</Table.Th>
        <Table.Th scope="col" w="12%">{status}</Table.Th>
        <Table.Th scope="col" w="17%" ta="end">{amount}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{items.map((item) => <Table.Tr key={item.id}>
        <Table.Td className={`${table.primary} ${table.full}`}>
          <TableTrigger onClick={() => select(item.id)}>
            {item.name || item.number || `CRM · ${item.sourceId}`}
            {item.name && item.number && <Text span display="block" size="xs" c="dimmed" fw={400} mt={2}>{item.number}</Text>}
          </TableTrigger>
        </Table.Td>
        <Table.Td data-label={customer}>{item.customerName || '—'}</Table.Td>
        <Table.Td data-label={project}>{item.projectName || '—'}</Table.Td>
        <Table.Td data-label={owner}>{item.ownerName}</Table.Td>
        <Table.Td data-label={date}>{item.orderDate || '—'}</Table.Td>
        <Table.Td data-label={status}>
          {item.status ? <Badge color="gray" variant="light" tt="none">{item.status}</Badge> : '—'}
        </Table.Td>
        <Table.Td data-label={amount} ta="end" fw={600}>
          {amountText(item.amount)}
          {item.amount !== null && item.currency && <Text span size="xs" fw={500} c="dimmed"> {item.currency}</Text>}
        </Table.Td>
      </Table.Tr>)}</Table.Tbody>
    </BusinessTable>
    {selected && <SalesOrderDialog key={selected.id} id={selected.id} close={close} onError={onError} />}
  </div>
}

export function SalesOrderDialog({ id, close, onError }: { id: string; close: () => void; onError: (error: unknown) => void }) {
  const { t } = useTranslation()
  const text = useBilingualText()
  const session = usePermission()
  // Opening from a project need not have a matching row on the current list page.
  // Never display cached details before this opening's access check has succeeded.
  const [verified, setVerified] = useState(false)
  const { data, error, mutate, isValidating } = useSWR(orderUrl(id), loadOrder, {
    revalidateOnMount: true, dedupingInterval: 0, refreshInterval: 0, shouldRetryOnError: false,
    onSuccess: () => setVerified(true), onError,
  })
  const detail = verified ? data : undefined
  const details = detail ? orderFields(detail, t, session.role === Role.Admin, onError) : undefined
  return <RecordDialog title={t('salesOrders.detail')} onClose={close} fields={details?.fields}
    size={details?.sections ? '64rem' : undefined}
    actions={detail?.linkedProjectId && session.allows('projects.access') && (
      <Button component={Link} to={`/projects/${encodeURIComponent(detail.linkedProjectId)}`} variant="light">
        {text('查看赢单项目', 'View won project')}
      </Button>
    )}>
    {details?.sections?.map(({ title, fields }) => <section key={title} aria-label={title}>
      <Title order={3} size="md" mb="xs">{title}</Title>
      <dl className={records.details} style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 26rem), 1fr))' }}>
        {fields.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>)}
    {error ? <ReadError error={error} loading={isValidating} retry={() => void mutate()} />
      : detail === null ? <Alert color="orange">{t('salesOrders.missing')}</Alert>
        : !detail && <WorkspacePending />}
  </RecordDialog>
}
