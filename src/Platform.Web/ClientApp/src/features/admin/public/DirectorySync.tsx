import { Alert, Badge, Button, Group, ScrollArea, SegmentedControl, Stack, Table, Text } from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSWRConfig } from 'swr'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { FormActions } from '@Shared/ui/FormActions'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { metrics, salesOrderDepartment, syncUrl, type Run, type RunPage, type SyncScope } from '../api/directorySync'
import { withAdminPage } from '../components/AdminPage'
import { SyncEntries, type SourceLookup } from '../components/SyncEntries'
import { scopeKey, SyncRead, useSyncLabels } from '../components/SyncRead'
import { WithAdminTab } from '../components/WithAdminTab'
import { useDirectorySync, useSyncPage } from '../hooks/useDirectorySync'
import adminTable from '../AdminListTable.module.css'

const views = ['latest', 'history', 'across'] as const
const confirmations = {
  directory: 'confirm', organization: 'confirmOrganization', projects: 'confirmProjects', 'sales-orders': 'confirmSalesOrders',
} as const
const statusColors = { running: 'blue', succeeded: 'teal', warning: 'orange', failed: 'red' }

function DirectorySync() {
  const { t } = useSyncLabels()
  const { mutate } = useSWRConfig()
  const [denied, setDenied] = useState(false)
  const revoke = () => {
    setDenied(true)
    void mutate((key) => typeof key === 'string' && key.startsWith(syncUrl), undefined, { revalidate: false })
  }
  return <WithAdminTab>
    {denied ? <Alert color="orange">{t('denied')}</Alert> : <SyncWorkspace onDenied={revoke} />}
  </WithAdminTab>
}

function SyncWorkspace({ onDenied }: { onDenied: () => void }) {
  const { t } = useSyncLabels()
  const { t: common, i18n } = useTranslation()
  const [view, setView] = useState<typeof views[number]>('latest')
  const [historyPage, setHistoryPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string>()
  const [trace, setTrace] = useState<SourceLookup>()
  const [scope, setScope] = useState<SyncScope>('directory')
  const [fullScan, setFullScan] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const changeScope = (next: SyncScope) => {
    setScope(next)
    setFullScan(false)
    setConfirming(false)
  }
  const changeView = (next: typeof view, lookup?: SourceLookup) => {
    setView(next)
    setSelectedId(undefined)
    setTrace(lookup)
  }
  const {
    latest, revision, historyRevision, submitting, running, waiting, failure, scopes, disconnected, canStart, start, refresh,
  } = useDirectorySync(scope, onDenied, () => {
    setHistoryPage(1)
    changeView('latest')
  })
  const { data } = latest
  // Never turn a pending confirmation for a removed scope into a directory write.
  if (!scopes.includes(scope)) changeScope(scopes[0])
  if (disconnected && confirming) setConfirming(false)
  const scopeLocked = !!submitting || running || confirming
  const multipleScopes = scopes.length > 1
  const namedScope = multipleScopes || scope === 'sales-orders'
  const applyLabel = t(namedScope ? `${scopeKey(scope)}Apply` : 'apply')
  const confirmKey = confirmations[scope]
  const projectsEnabled = scopes.includes('projects')
  const salesOrdersEnabled = scopes.includes('sales-orders')
  const salesOrderScope = scope === 'sales-orders' && salesOrdersEnabled
  const ownerNotice = salesOrderScope ? (
    <Stack gap={4}>
      <Text size="sm">{t('salesOrderScope', { department: salesOrderDepartment })}</Text>
      <Text size="sm" c="dimmed">{t('salesOrderModes')}</Text>
    </Stack>
  ) : scope === 'projects' && projectsEnabled && data && (
    <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
      {t('projectOwners', {
        ownerCount: data.projectOwners.length,
        names: new Intl.ListFormat(i18n.resolvedLanguage).format(data.projectOwners.map(({ name }) => name.trim())),
      })}
    </Text>
  )
  const historyUrl = view === 'history' && historyPage > 1 ? `${syncUrl}?page=${historyPage}` : null
  const older = useSyncPage<RunPage>(historyUrl, historyRevision, onDenied)
  const history = historyUrl ? older : latest
  const page = history.data
  const last = page ? Math.max(1, Math.ceil(page.total / page.pageSize)) : 1
  if (view === 'history' && page && !history.error && !history.isValidating && historyPage > last) setHistoryPage(last)
  const run = view === 'latest' ? (waiting ? undefined : data?.items[0]) : page?.items.find((item) => item.id === selectedId)
  if (selectedId && page && !run) setSelectedId(undefined)
  const live = view !== 'history' || run?.id === data?.items[0]?.id
  const loading = latest.isValidating || older.isValidating

  return <>
    <WorkspaceToolbar actions={<>
      {multipleScopes && <SegmentedControl aria-label={t('submitScope')} h="var(--app-toolbar-field-size)"
        value={scope} disabled={scopeLocked} onChange={(value) => changeScope(value as SyncScope)}
        data={scopes.map((value) => ({ value, label: t(scopeKey(value)) }))} />}
      <Button variant="light" h="var(--app-toolbar-field-size)" disabled={!canStart} loading={submitting === 'preview'}
        onClick={() => void start('preview', fullScan)}>{t(namedScope ? `${scopeKey(scope)}Preview` : 'preview')}</Button>
      <Button h="var(--app-toolbar-field-size)" disabled={!canStart} loading={submitting === 'apply'}
        onClick={() => setConfirming(true)}>{applyLabel}</Button>
    </>}>
      <SegmentedControl aria-label={t('title')} h="var(--app-toolbar-field-size)" value={view}
        data={views.map((value) => ({ value, label: t(value) }))}
        onChange={(value) => changeView(value as typeof view)} />
      <RefreshButton label={common('common.button.refresh')} loading={loading} disabled={!!submitting} onClick={refresh} />
      {data && <Text size="sm" c="dimmed">{!data.configured && !salesOrdersEnabled ? t('notConfigured') : data.intervalHours > 0
        ? t('schedule', { hours: data.intervalHours }) : t('scheduleOff')}</Text>}
      {running && (view !== 'latest' || waiting) && <Badge color="blue" tt="none" role="status">
        {waiting ? t('accepted') : t('running')}
      </Badge>}
    </WorkspaceToolbar>
    {ownerNotice}
    {salesOrderScope && <Group gap="sm">
      <SegmentedControl aria-label={t('mode')} value={fullScan ? 'full' : 'incremental'} disabled={scopeLocked}
        onChange={(value) => setFullScan(value === 'full')}
        data={[{ value: 'incremental', label: t('salesOrderIncremental') }, { value: 'full', label: t('salesOrderFullScan') }]} />
      <Text size="sm" c="dimmed" flex={1} miw="min(100%, 20rem)">{t('salesOrderScanHint')}</Text>
    </Group>}
    {disconnected && <Alert color="orange" role="alert">{t('salesOrderDisconnected')}</Alert>}
    {data && (!projectsEnabled || !salesOrdersEnabled) && <Group gap="sm">
      {!projectsEnabled && <Text size="sm" c="dimmed">{t('projectsNotConfigured')}</Text>}
      {!salesOrdersEnabled && <Text size="sm" c="dimmed">{t('salesOrdersNotConfigured', { department: salesOrderDepartment })}</Text>}
    </Group>}
    {failure && <Alert color="red" role="alert">{failure}</Alert>}
    <SyncRead query={latest} />
    {historyUrl && <SyncRead query={older} />}
    {view === 'history' && page && !run && <History data={page} page={historyPage} setPage={setHistoryPage} select={setSelectedId} />}
    {view === 'latest' && data && !run && !waiting && <Empty appearance="panel" description={t('noRuns')} />}
    {view === 'history' && run && <Group><Button variant="light" onClick={() => setSelectedId(undefined)}>{t('back')}</Button></Group>}
    {run && <RunSummary run={run} />}
    {data && (view === 'across' || run) && <SyncEntries key={run?.id ?? 'across'} run={run}
      revision={live ? revision : historyRevision} initial={trace} onDenied={onDenied} onTrace={(lookup) => changeView('across', lookup)} />}
    <DraggableModal opened={confirming} appearance="compact" title={t(confirmKey)} onClose={() => setConfirming(false)}>
      <Stack>
        {salesOrderScope && <Text size="sm" fw={600}>{t('mode')} · {t(fullScan ? 'salesOrderFullScan' : 'salesOrderIncremental')}</Text>}
        {ownerNotice}
        <Text size="sm">{t(`${confirmKey}Message`)}</Text>
        <FormActions cancelLabel={common('common.modal.cancel')} onCancel={() => setConfirming(false)}
          submitLabel={applyLabel} submitDisabled={!canStart} onSubmitClick={() => {
            if (!confirming) return
            setConfirming(false)
            void start('apply', fullScan)
          }} />
      </Stack>
    </DraggableModal>
  </>
}

function RunSummary({ run }: { run: Run }) {
  const { t, time, trigger, runScope } = useSyncLabels()
  return <>
    <Stack gap={4} style={{ overflowWrap: 'anywhere' }}>
      <Group gap="sm">
        <Text fw={650}>{runScope(run.rules)} · {t(run.mode)}</Text>
        <Badge tt="none" color={statusColors[run.status]} role="status">{t(run.status)}</Badge>
        <Text size="sm">{trigger(run.trigger)} · {time(run.startedAt)}{run.finishedAt && ` – ${time(run.finishedAt)}`}</Text>
        <Text size="sm" c="dimmed">{t('runId')} · {run.id}</Text>
      </Group>
      {run.message && <Text size="sm" c={run.status === 'failed' ? 'red' : undefined} style={{ whiteSpace: 'pre-wrap' }}>{run.message}</Text>}
    </Stack>
    {!!run.counts.length && <BusinessTable variant="metrics" aria-label={t('stats')} horizontalSpacing="xs">
      <Table.Thead><Table.Tr>
        <Table.Th scope="col">{t('kind')}</Table.Th>
        {metrics.map((key) => <Table.Th key={key} scope="col" ta="right">{t(key)}</Table.Th>)}
      </Table.Tr></Table.Thead>
      <Table.Tbody>{run.counts.map((row) => <Table.Tr key={row.kind}>
        <Table.Td>{t(row.kind)}</Table.Td>
        {metrics.map((key) => <Table.Td key={key} ta="right" fw={key === 'issues' && row.issues ? 700 : undefined}>{row[key]}</Table.Td>)}
      </Table.Tr>)}</Table.Tbody>
    </BusinessTable>}
  </>
}

function History({ data, page, setPage, select }: {
  data: RunPage; page: number; setPage: (page: number) => void; select: (id: string) => void
}) {
  const { t, time, trigger, runScope } = useSyncLabels()
  if (!data.total) return <Empty appearance="panel" description={t('noRuns')} />
  return <>
    <ScrollArea.Autosize mah="65vh" scrollbarSize={5} offsetScrollbars="present"
      classNames={{ content: adminTable.tableContent, viewport: adminTable.tableViewport }}>
      <BusinessTable variant="clickable" layout="fixed" stickyHeader miw={900} aria-label={t('history')}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w="14rem">{t('started')}</Table.Th>
          <Table.Th scope="col" w="13rem">{t('finished')}</Table.Th>
          <Table.Th scope="col" w="16%">{t('runScope')}</Table.Th>
          <Table.Th scope="col" w="14%">{t('status')}</Table.Th>
          <Table.Th scope="col" w="10%" ta="right">{t('issues')}</Table.Th>
          <Table.Th scope="col">{t('message')}</Table.Th>
        </Table.Tr></Table.Thead>
        <Table.Tbody>{data.items.map((run) => <Table.Tr key={run.id}>
          <Table.Td><TableTrigger aria-haspopup={false} onClick={() => select(run.id)}>{time(run.startedAt)}</TableTrigger>
            <Text size="xs" c="dimmed" truncate>{run.id}</Text></Table.Td>
          <Table.Td>{time(run.finishedAt)}</Table.Td>
          <Table.Td>{runScope(run.rules)}<Text size="xs" c="dimmed">{t(run.mode)} · {trigger(run.trigger)}</Text></Table.Td>
          <Table.Td><Badge tt="none" color={statusColors[run.status]}>{t(run.status)}</Badge></Table.Td>
          <Table.Td ta="right">{run.counts.length ? run.counts.reduce((sum, item) => sum + item.issues, 0) : '—'}</Table.Td>
          <Table.Td><Text size="sm" lineClamp={2}>{run.message || '—'}</Text></Table.Td>
        </Table.Tr>)}</Table.Tbody>
      </BusinessTable>
    </ScrollArea.Autosize>
    <ListFooter appearance="compact" page={page} total={data.total} pageSize={data.pageSize} onPageChange={setPage}>
      {t('runCount', { count: data.total })}
    </ListFooter>
  </>
}

export default withAdminPage(DirectorySync)
