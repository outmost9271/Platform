import { Group, Radio, Stack, Table, Text, Title } from '@mantine/core'
import { Link } from 'react-router'
import useSWR from 'swr'
import { isForbiddenError, isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError } from '@Shared/layout/ReadFeedback'
import table from '@Shared/styles/ResponsiveTable.module.css'
import records from '@Shared/styles/Table.module.css'
import { AppMultiSelect } from '@Shared/ui/AppSelect'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { loadProjectsData, projectsBaseUrl, type ProjectDetail, type ProjectSalesOrder } from '../api/projectApi'
import { useProjectResults, useStageFieldLabel } from '../model/projectLabels'
import { orderTotals, projectChoices, type StageDraft } from '../model/workflow'
import css from './Journey.module.css'

function orderChoice(order: ProjectSalesOrder) {
  return { id: order.id, name: [order.number, order.name, order.projectName].filter(Boolean).join(' · ') || order.id }
}

const amountText = ({ amount, currency }: ProjectSalesOrder) => [amount || '—', currency].filter(Boolean).join(' ')

export function useClosingOrders(project: ProjectDetail, userId: string, winning: boolean, ids: string[] = []) {
  const text = useBilingualText()
  const enabled = winning && project.salesOrders !== null
  const url = `${projectsBaseUrl}/${encodeURIComponent(project.id)}/sales-order-options`
  const request = useSWR<ProjectSalesOrder[]>(enabled ? [url, userId, project.version] : null, () => loadProjectsData<ProjectSalesOrder[]>(url), {
    keepPreviousData: false, dedupingInterval: 0, refreshInterval: 0, shouldRetryOnError: false,
  })
  const denied = project.salesOrders === null || isForbiddenError(request.error)
    ? text('赢单需要销售订单查看权限，请联系管理员。', 'Ask an administrator for sales order access to record a win.') : null
  const visible = enabled && !isResourceUnavailable(request.error)
  const options = visible ? request.data : undefined
  const records = visible ? options ?? project.salesOrders : null
  const byId = new Map(records?.map(order => [order.id, order]))
  const selected = ids.flatMap(id => byId.get(id) ?? [])
  // Only the server's current options may be picked. Keep missing IDs as removable pills, not selectable orders.
  const choices = projectChoices(options?.map(orderChoice), ids.map((id, index) => {
    const order = byId.get(id)
    return order ? orderChoice(order) : { id, name: text(`订单 ${index + 1}`, `Order ${index + 1}`) }
  }), text('已失效', 'Unavailable'))
  function selectionHint() {
    if (!winning) return null
    if (denied) return denied
    if (request.error) return text('无法核对销售订单', 'Unable to verify sales orders')
    if (!options || request.isValidating) return text('正在核对销售订单…', 'Checking sales orders…')
    if (choices.invalid) return text('请移除已失效的销售订单，再核对选择。', 'Remove unavailable sales orders and review your selection.')
    if (!options.length) return text('当前客户暂无可关联的销售订单。', 'No sales orders are available for this customer.')
    return ids.length ? null : text('赢单需至少关联一张销售订单。', 'Select at least one sales order to record a win.')
  }
  return { denied, choices, selected, byId, hint: selectionHint(), loading: request.isValidating, error: request.error,
    disabled: !options || !!request.error || request.isValidating || !choices.data.length, retry: () => { void request.mutate() } }
}

export function OrderSummary({ orders, confirmation = false }: { orders: ProjectSalesOrder[] | null; confirmation?: boolean }) {
  const text = useBilingualText()
  if (!orders) return <Text size="sm" c="dimmed">{text('没有销售订单查看权限。', 'You do not have access to sales orders.')}</Text>
  if (!orders.length) return <Text className={css.prose}>{text('未关联', 'Not linked')}</Text>
  const date = text('订单日期', 'Order date')
  const amount = text('订单金额', 'Order amount')
  const totals = orderTotals(orders)
  return <Stack gap="xs">
    <div className={table.regular}>
      <BusinessTable variant={confirmation ? 'plain' : 'clickable'} aria-label={text('销售订单明细', 'Sales order details')} layout="fixed" tabularNums>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col">{text('销售订单', 'Sales order')}</Table.Th>
          {!confirmation && <Table.Th scope="col" w="9rem">{date}</Table.Th>}
          <Table.Th scope="col" w={confirmation ? '45%' : '32%'} ta="end">{amount}</Table.Th>
        </Table.Tr></Table.Thead>
        <Table.Tbody>{orders.map(order => {
          const label = order.number || order.name || order.id
          return <Table.Tr key={order.id}>
            <Table.Td className={table.primary}>
              {confirmation ? label : <Link className={records.trigger} to={`/sales-orders?orderId=${encodeURIComponent(order.id)}`}>{label}</Link>}
              {order.number && order.name && <Text size="sm" c="dimmed">{order.name}</Text>}
            </Table.Td>
            {!confirmation && <Table.Td data-label={date}>{order.orderDate || '—'}
              {order.status && <Text size="sm" c="dimmed">{order.status}</Text>}
            </Table.Td>}
            <Table.Td data-label={amount} ta="end">{amountText(order)}</Table.Td>
          </Table.Tr>
        })}</Table.Tbody>
      </BusinessTable>
    </div>
    <Text size="sm" ta="end" fw={600}>
      {totals ? text(`合计：${totals.join('、')}`, `Total: ${totals.join(', ')}`)
        : text('部分订单缺少金额或币种，未计算合计。', 'Total unavailable: an amount or currency is missing.')}
      {totals && !orders[0].currency?.trim() && text('（按原值合计，币种未标注）', ' (raw amounts, currency not specified)')}
    </Text>
  </Stack>
}

export function ClosingFields({ project, draft, outcomes, orders, edit }: {
  project: ProjectDetail; draft: StageDraft; outcomes: string[]; orders: ReturnType<typeof useClosingOrders>; edit?: (patch: Partial<StageDraft>) => void
}) {
  const text = useBilingualText()
  const results = useProjectResults()
  const fieldLabel = useStageFieldLabel()
  const result = draft.fields.项目结果
  const label = text('关联销售订单', 'Linked sales orders')
  if (!edit) {
    const rows = [[fieldLabel('项目结果'), results[result]]]
    if (project.completedDate) rows.push([fieldLabel('完结日期'), project.completedDate])
    return <Stack gap={0}>
      {rows.map(([name, value]) => <section className={css.readField} key={name}>
        <Title order={3}>{name}</Title><Text className={css.prose}>{value || '—'}</Text>
      </section>)}
      {result === 'won' && <section className={css.readField}>
        <Title order={3} mb="xs">{label}</Title><OrderSummary orders={project.salesOrders} />
      </section>}
    </Stack>
  }
  const { choices, loading, error, selected, byId, denied } = orders
  return <Stack gap="md" className={css.editFields}>
    <Radio.Group label={fieldLabel('项目结果')} value={result} required
      onChange={value => edit({ fields: { 项目结果: value }, salesOrderIds: value === 'won' ? [] : undefined })}>
      <Group gap="xl" mt={4}>{outcomes.map(key => <Radio key={key} value={key} label={results[key]} disabled={key === 'won' && !!denied} />)}</Group>
    </Radio.Group>
    {denied && outcomes.includes('won') && result !== 'won' && <Text size="sm" c="dimmed">{denied}</Text>}
    {result === 'won' && !denied && <>
      {!isResourceUnavailable(error) && <AppMultiSelect label={label} required aria-required searchable clearable openOnFocus={false}
        description={text('仅可选择客户全称与当前项目一致的订单，可多选。', 'Select one or more orders matching the full customer name.')}
        placeholder={choices.value.length ? undefined : text('搜索单号、订单名称或项目名称', 'Search by number, order or project name')}
        data={choices.data} value={choices.value} hidePickedOptions={choices.invalid} disabled={orders.disabled}
        loading={loading} aria-busy={loading} aria-invalid={choices.invalid} error={choices.invalid}
        nothingFoundMessage={text('没有匹配的销售订单', 'No matching sales orders')}
        renderOption={({ option }) => {
          const order = byId.get(option.value)
          return <>{option.label}{order && <Text size="xs">{order.orderDate || '—'} · {amountText(order)}</Text>}</>
        }}
        onChange={salesOrderIds => edit({ salesOrderIds })} />}
      {error && <ReadError error={error} loading={loading} retry={orders.retry} />}
      {!!selected.length && <OrderSummary orders={selected} />}
    </>}
  </Stack>
}
