import { Alert, Badge, Table, Text, Title } from '@mantine/core'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import useSWR, { useSWRConfig } from 'swr'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import table from '@Shared/styles/ResponsiveTable.module.css'
import records from '@Shared/styles/Table.module.css'
import { BusinessTable, RecordDialog, TableTrigger, useRecordSelection } from '@Shared/ui/BusinessTable'
import { formatDateTime } from '@Shared/utils/businessDate'
import { loadOrder, orderUrl, type OrderDetail, type OrderRow } from './salesOrdersApi'

// Group only the integer part; the CRM does not impose a currency or a fixed scale.
function amountText(amount: string | null) {
  return amount?.replace(/^-?\d+/, (integer) => integer.replace(/\B(?=(\d{3})+$)/g, ',')) ?? '—'
}

function orderFields(detail: OrderDetail, t: TFunction) {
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
  const { webFields } = detail
  if (!webFields || !Object.keys(webFields).length) return { fields: [
    field('number', detail.number), ...name, field('customer', detail.customerName), field('project', detail.projectName),
    owner, ...state, amount, currency, remark, ...sync,
  ] }

  // Only show the approved display strings, never arbitrary keys or links from the snapshot.
  const web = (key: string) => field(`web.${key}`, webFields[key])
  return { sections: [
    { title: t('salesOrders.sections.basic'), fields: [
      field('orderNumber', detail.number), field('projectName', detail.projectName), field('customerName', detail.customerName),
      web('manufacturerSales'), web('partnerName'), web('salesType'), web('companyName'), amount, web('purchaseCost'),
      owner, web('performanceDepartment'), web('marketingExpense'), web('usedMarketingExpense'), web('remainingMarketingExpense'),
      web('grossProfit'), web('grossMargin'), web('source'), web('recordType'), web('businessType'), web('invoiceRequired'),
      web('invoiceType'), web('invoiceEmail'), web('contracts'), web('contractType'), web('profitCalculation'),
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
  const { cache, mutate: updateCache } = useSWRConfig()
  const { data: detail, error, mutate, isValidating } = useSWR(
    selected ? orderUrl(selected.id) : null, loadOrder,
    { keepPreviousData: false, dedupingInterval: 0, refreshInterval: 0, shouldRetryOnError: false, onError }
  )
  const details = detail ? orderFields(detail, t) : undefined
  const customer = t('salesOrders.customer')
  const project = t('salesOrders.project')
  const owner = t('salesOrders.owner')
  const date = t('salesOrders.date')
  const status = t('salesOrders.status')
  const amount = t('salesOrders.amount')

  function openOrder(id: string) {
    // Never replay restricted fields while waiting for the current access decision.
    const url = orderUrl(id)
    if (cache.get(url)?.data?.webFields) void updateCache(url, undefined)
    select(id)
  }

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
          <TableTrigger onClick={() => openOrder(item.id)}>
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
    {selected && <RecordDialog title={t('salesOrders.detail')} onClose={close} fields={details?.fields}
      size={details?.sections ? '64rem' : undefined}>
      {details?.sections?.map(({ title, fields }) => <section key={title} aria-label={title}>
        <Title order={3} size="md" mb="xs">{title}</Title>
        <dl className={records.details} style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 26rem), 1fr))' }}>
          {fields.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </section>)}
      {error ? <ReadError error={error} loading={isValidating} retry={() => void mutate()} />
        : detail === null ? <Alert color="orange">{t('salesOrders.missing')}</Alert>
          : !detail && <WorkspacePending />}
    </RecordDialog>}
  </div>
}
