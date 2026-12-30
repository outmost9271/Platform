import { Alert, Badge, Table, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { BusinessTable, RecordDialog, TableTrigger, useRecordSelection } from '@Shared/ui/BusinessTable'
import { formatDateTime } from '@Shared/utils/businessDate'
import { loadOrder, orderUrl, type OrderRow } from './salesOrdersApi'

// Group only the integer part; the CRM does not impose a currency or a fixed scale.
function amountText(amount: string | null) {
  return amount?.replace(/^-?\d+/, (integer) => integer.replace(/\B(?=(\d{3})+$)/g, ',')) ?? '—'
}

export function SalesOrderRecords({ items, onError }: { items: OrderRow[]; onError: (error: unknown) => void }) {
  const { t } = useTranslation()
  const { selected, select, close } = useRecordSelection(items)
  const { data: detail, error, mutate, isValidating } = useSWR(
    selected ? orderUrl(selected.id) : null, loadOrder,
    { keepPreviousData: false, dedupingInterval: 0, refreshInterval: 0, shouldRetryOnError: false, onError }
  )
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
    {selected && <RecordDialog title={t('salesOrders.detail')} onClose={close} fields={detail ? [
      { label: t('salesOrders.number'), value: detail.number },
      ...(detail.name ? [{ label: t('salesOrders.name'), value: detail.name }] : []),
      { label: customer, value: detail.customerName },
      { label: project, value: detail.projectName },
      { label: owner, value: detail.ownerName },
      { label: date, value: detail.orderDate },
      { label: status, value: detail.status || '—' },
      { label: amount, value: amountText(detail.amount) },
      { label: t('salesOrders.currency'), value: detail.currency || '—' },
      { label: t('salesOrders.remark'), value: detail.remark },
      { label: t('salesOrders.sourceId'), value: detail.sourceId },
      { label: t('salesOrders.modified'), value: formatDateTime(detail.sourceModifiedAt) },
      { label: t('salesOrders.synced'), value: formatDateTime(detail.syncedAt) },
    ] : undefined}>
      {error ? <ReadError error={error} loading={isValidating} retry={() => void mutate()} />
        : detail === null ? <Alert color="orange">{t('salesOrders.missing')}</Alert>
          : !detail && <WorkspacePending />}
    </RecordDialog>}
  </div>
}
