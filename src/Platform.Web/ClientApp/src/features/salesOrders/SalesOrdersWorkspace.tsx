import { Button, Group, Stack, Text } from '@mantine/core'
import { mdiMagnify, mdiReceiptTextOutline } from '@mdi/js'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { isForbiddenError, isUnauthorizedError } from '@Shared/api/httpError'
import { usePagedSearch } from '@Shared/hooks/usePagedSearch'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { AppSelect } from '@Shared/ui/AppSelect'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { SearchInput } from '@Shared/ui/SearchInput'
import { formatDateTime } from '@Shared/utils/businessDate'
import { readPhase } from '@Shared/utils/readPhase'
import { isUuid } from '@Shared/utils/uuid'
import { SalesOrderDialog, SalesOrderRecords } from './SalesOrderRecords'
import { loadOrders, ordersRoot, ordersUrl, type OrderOwner } from './salesOrdersApi'

export function SalesOrdersWorkspace({ onDenied }: { onDenied: () => void }) {
  const { t } = useTranslation()
  const { mutate: updateCache } = useSWRConfig()
  const [params, setParams] = useSearchParams()
  const orderId = params.get('orderId')?.toLowerCase()
  const closeLinkedOrder = () => {
    const next = new URLSearchParams(params)
    next.delete('orderId')
    setParams(next, { replace: true })
  }
  const [page, setPage] = useState(1)
  const [owner, setOwner] = useState<OrderOwner>()
  const [status, setStatus] = useState<string | null>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  const search = usePagedSearch('', setPage)
  const filtered = Boolean(search.input.trim() || owner || status)
  const url = search.pending ? null : ordersUrl(page, search.query, owner?.id, status)

  function handleError(error: unknown) {
    if (!isUnauthorizedError(error) && !isForbiddenError(error)) return
    onDenied()
    void updateCache((key) => typeof key === 'string' && (key.startsWith(`${ordersRoot}?`) || key.startsWith(`${ordersRoot}/`)),
      undefined, { revalidate: false })
  }

  const { data: result, error, isValidating, mutate } = useSWR(url, loadOrders, {
    keepPreviousData: true, dedupingInterval: 0, refreshInterval: 0, shouldRetryOnError: false,
    onError: handleError,
    onSuccess: (fresh) => {
      const current = Math.min(fresh.page, fresh.lastPage)
      if (current !== page) setPage(current)
    },
  })
  // Only the filter choices and sync time span queries. Never show old rows, counts or detail triggers.
  const data = result && result.url === url && result.page === page && page <= result.lastPage ? result : undefined
  const phase = readPhase({ hasData: !!data, empty: data?.total === 0, error, validating: isValidating })
  const empty = data?.lastSyncedAt === null ? 'notSynced' : filtered ? 'noMatch' : 'empty'
  const owners = result?.owners ?? []
  const statuses = result?.statuses ?? []
  const refresh = () => { void mutate() }

  return <>
    <WorkspaceToolbar actions={<Stack align="flex-end" gap={0}>
      <Text size="sm" fw={500}>{t('salesOrders.source')}</Text>
      {result?.lastSyncedAt && <Text size="xs" c="dimmed">
        {t('salesOrders.lastSync', { time: formatDateTime(result.lastSyncedAt) })}
      </Text>}
    </Stack>}>
      <Group gap="xs" miw={0} role="search" aria-label={t('common.tab.sales_orders')}>
        <SearchInput ref={searchBox} w="clamp(17rem, 24vw, 23rem)" maw="100%" placeholder={t('salesOrders.search')}
          value={search.input} loading={search.pending} onChange={(event) => search.setInput(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') search.setInput('')
            if (event.key === 'Enter') search.apply()
          }} />
        <AppSelect appearance="toolbar" w="10rem" searchable clearable filterActive={!!owner}
          aria-label={t('salesOrders.owner')} placeholder={t('salesOrders.allOwners')} value={owner?.id ?? null}
          disabled={!owner && !owners.length} nothingFoundMessage={t('common.content.no_data')}
          data={(owner && !owners.some(({ id }) => id === owner.id) ? [owner, ...owners] : owners)
            .map(({ id, name }) => ({ value: id, label: name }))}
          onChange={(value) => {
            setOwner(owners.find(({ id }) => id === value))
            search.apply()
          }} />
        <AppSelect appearance="toolbar" w="10rem" clearable filterActive={!!status}
          aria-label={t('salesOrders.status')} placeholder={t('salesOrders.allStatuses')} value={status}
          disabled={!status && !statuses.length} data={status && !statuses.includes(status) ? [status, ...statuses] : statuses}
          onChange={(value) => {
            setStatus(value)
            search.apply()
          }} />
        <RefreshButton label={t('common.button.refresh')} loading={isValidating} disabled={search.pending} onClick={refresh} />
        {filtered && <Button variant="subtle" px="xs" h="var(--app-toolbar-field-size)" onClick={() => {
          search.setInput('')
          setOwner(undefined)
          setStatus(null)
          setPage(1)
          searchBox.current?.focus()
        }}>{t('salesOrders.clearFilters')}</Button>}
      </Group>
    </WorkspaceToolbar>
    {orderId && isUuid(orderId) && <SalesOrderDialog key={orderId} id={orderId} close={closeLinkedOrder} onError={handleError} />}
    {phase === 'failed' && <ReadError error={error} retry={refresh} loading={isValidating} />}
    {phase === 'stale' && <RetryNotice appearance="quiet" loading={isValidating} retryLabel={t('common.button.retry')} onRetry={refresh}>
      {t('salesOrders.refreshError')}
    </RetryNotice>}
    {phase === 'pending' && <WorkspacePending />}
    {data && (data.items.length ? <SalesOrderRecords key={data.url} items={data.items} onError={handleError} /> : (
      <Empty appearance="panel" mdiPath={empty === 'noMatch' ? mdiMagnify : mdiReceiptTextOutline}
        title={t(`salesOrders.${empty}`)} description={t(`salesOrders.${empty}Hint`)} />
    ))}
    {(phase === 'pending' || !!data?.total) && <ListFooter px="md" pending={!data} total={data?.total ?? 0}
      pageSize={data?.pageSize} page={page} onPageChange={setPage}>
      {data && t('salesOrders.total', { count: data.total })}
    </ListFooter>}
  </>
}
