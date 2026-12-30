import { Badge, Button, Group, Stack, Table, Text, Title } from '@mantine/core'
import { mdiFileDocumentOutline } from '@mdi/js'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import table from '@Shared/styles/ResponsiveTable.module.css'
import records from '@Shared/styles/Table.module.css'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { SearchInput } from '@Shared/ui/SearchInput'
import { formatDateTime } from '@Shared/utils/businessDate'
import { formatMoney } from '@Shared/utils/currency'
import type { ProjectQuote } from '../api/projectApi'
import { bidKindLabel } from '../model/bidDraft'
import { useQuoteLabels } from '../model/projectLabels'
import { projectQuotes } from '../model/workflow'
import styles from './BidDesk.module.css'

// Kept by the project while drilling into a quote. The outer listKey belongs to the project's origin.
export type BidListPosition = { query: string; id: string; top: number }

export function BidList({ quotes, create, position, remember }: {
  quotes: ProjectQuote[]
  create: ReactNode
  position: BidListPosition | null
  remember: (position: BidListPosition) => void
}) {
  const text = useBilingualText()
  const statuses = useQuoteLabels()
  const { search, state } = useLocation()
  const [saved] = useState(position)
  const [query, setQuery] = useState(saved?.query ?? '')
  const previous = useRef<HTMLAnchorElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const term = query.trim().toLowerCase()
  const { approved } = projectQuotes(quotes)
  const statusLabel = (quote: ProjectQuote) => quote.historicalReview && quote.status === 'pending'
    ? text('待核价', 'Awaiting verification') : statuses[quote.status][0]
  const rows = quotes.filter((quote) => !term || [quote.code, bidKindLabel(quote.kind, text), statusLabel(quote), quote.submittedByName]
    .some((value) => value.toLowerCase().includes(term)) || (quote.kind !== 'simple' && quote.lines.some(({ product, name }) =>
      product.toLowerCase().includes(term) || name.toLowerCase().includes(term)))).reverse()
  useLayoutEffect(() => {
    if (!saved) return
    const frame = requestAnimationFrame(() => {
      window.scrollTo({ top: saved.top, behavior: 'instant' })
      previous.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [saved])

  const items = text('报价内容', 'Items')
  const status = text('状态', 'Status')
  const amount = text('含税报价', 'Quote incl. tax')
  const cost = text('采购成本', 'Purchase cost')
  const submitter = text('提交人', 'Submitted by')
  const time = text('提交时间', 'Submitted at')
  return <Stack gap="md">
    <WorkspaceToolbar actions={create}>
      <Title order={2} fz="var(--app-section-title-size)">{text('报价单', 'Quotes')}</Title>
      <Text size="sm" c="dimmed">{text(`共 ${rows.length} 单`, `${rows.length} total`)}</Text>
      {quotes.length > 0 && <SearchInput ref={input} w="18rem" maw="100%" value={query}
        placeholder={text('搜索单号、产品、状态或提交人', 'Search quotes, items, status or submitter')}
        onChange={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => { if (event.key === 'Escape') setQuery('') }} />}
    </WorkspaceToolbar>
    {!quotes.length ? <Empty appearance="panel" mdiPath={mdiFileDocumentOutline} title={text('暂无报价', 'No quotes yet')}
      description={create ? text('标准报价单按产品明细计价，简易报价单只填整单金额。', 'Use a standard quote for line items or a simple quote for totals only.') : undefined} />
      : !rows.length ? <Empty appearance="panel" title={text('未找到报价单', 'No matching quotes')}
        action={<Button variant="subtle" onClick={() => { setQuery(''); input.current?.focus() }}>{text('清空搜索', 'Clear search')}</Button>} />
      : <div className={table.wide}>
        <BusinessTable variant="clickable" aria-label={text('报价单列表', 'Quote list')} layout="fixed" tabularNums>
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" w="11%">{text('报价单号', 'Quote number')}</Table.Th>
            <Table.Th scope="col">{items}</Table.Th>
            <Table.Th scope="col" w="14%" ta="end">{cost}</Table.Th>
            <Table.Th scope="col" w="14%" ta="end">{amount}</Table.Th>
            <Table.Th scope="col" w="14%">{status}</Table.Th>
            <Table.Th scope="col" w="13%">{submitter}</Table.Th>
            <Table.Th scope="col" w="11.5rem">{time}</Table.Th>
          </Table.Tr></Table.Thead>
          <Table.Tbody>{rows.map((quote) => {
            const simple = quote.kind === 'simple'
            const hasAmounts = simple || quote.lines.length > 0
            const params = new URLSearchParams(search)
            params.set('quoteId', quote.id)
            return <Table.Tr key={quote.id}>
              <Table.Td className={table.primary} ff="monospace">
                <Link className={records.trigger} aria-label={text(`查看报价单 ${quote.code}`, `View quote ${quote.code}`)}
                  to={`?${params}`} state={state} ref={saved?.id === quote.id ? previous : undefined}
                  onClick={(event) => {
                    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                      remember({ query, id: quote.id, top: window.scrollY })
                    }
                  }}>{quote.code}</Link>
              </Table.Td>
              <Table.Td data-label={items}>
                <Text size="sm">{bidKindLabel(quote.kind, text)}</Text>
                {quote.historicalReview && <Text size="xs" c="dimmed">{text('AI 助手手动补录', 'Entered manually by the AI assistant')}</Text>}
                {!simple && hasAmounts && <Group gap={6} wrap="nowrap" c="dimmed">
                  <Text size="xs" miw={0} lineClamp={1} title={quote.lines[0].product}>{quote.lines[0].product}</Text>
                  {quote.lines.length > 1 && <Text size="xs" flex="none">
                    {text(`等 ${quote.lines.length} 项`, `${quote.lines.length} items`)}
                  </Text>}
                </Group>}
              </Table.Td>
              <Table.Td data-label={cost} ta="end">{hasAmounts ? formatMoney(quote.costTotal) : '—'}</Table.Td>
              <Table.Td data-label={amount} ta="end"><span className={styles.amount}>{hasAmounts ? formatMoney(quote.total) : '—'}</span></Table.Td>
              <Table.Td data-label={status}>
                <Group gap={6}>
                  <Badge variant="light" color={statuses[quote.status][1]}>{statusLabel(quote)}</Badge>
                  {approved === quote && <Text size="xs" className={styles.secondary}>{text('已生效', 'Effective')}</Text>}
                </Group>
              </Table.Td>
              <Table.Td data-label={submitter}>{quote.submittedByName || '—'}</Table.Td>
              <Table.Td data-label={time} className={styles.secondary}>{quote.submittedAt ? formatDateTime(quote.submittedAt) : '—'}</Table.Td>
            </Table.Tr>
          })}</Table.Tbody>
        </BusinessTable>
      </div>}
  </Stack>
}
