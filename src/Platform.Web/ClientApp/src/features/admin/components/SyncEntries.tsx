import { Button, ScrollArea, Table, Text } from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePagedSearch } from '@Shared/hooks/usePagedSearch'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { AppSelect } from '@Shared/ui/AppSelect'
import { BusinessTable, RecordDialog, TableTrigger, useRecordSelection } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import { SearchInput } from '@Shared/ui/SearchInput'
import { actions, entriesUrl, kinds, kindsByRules, type Entry, type Run, type SyncPage } from '../api/directorySync'
import { useSyncPage } from '../hooks/useDirectorySync'
import { SyncRead, useSyncLabels } from './SyncRead'
import adminTable from '../AdminListTable.module.css'

export interface SourceLookup { kind: Entry['kind']; search: string }

export function SyncEntries({ run, revision, initial, onTrace, onDenied }: {
  run?: Run
  revision: number
  initial?: SourceLookup
  onTrace: (lookup: SourceLookup) => void
  onDenied: () => void
}) {
  const { t, time, runScope } = useSyncLabels()
  const { t: common } = useTranslation()
  const runId = run?.id
  const availableKinds = run ? kindsByRules[run.rules] : kinds
  const [page, setPage] = useState(1)
  const [kind, setKind] = useState<string>(initial?.kind ?? '')
  const [action, setAction] = useState('')
  const search = usePagedSearch(initial?.search ?? '', setPage)
  const url = entriesUrl(page, { runId, kind, action, search: search.query })
  const query = useSyncPage<SyncPage<Entry>>(search.pending ? null : url, revision, onDenied)
  const data = query.data
  const last = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  if (data && !query.error && !query.isValidating && page > last) setPage(last)

  const rows = data?.items.map((item) => ({ id: `${item.runId}:${item.kind}:${item.sourceId}`, item }))
  const { selected, select, close } = useRecordSelection(rows)
  const filtered = Boolean(kind || action || search.input)
  const reset = (lookup?: SourceLookup) => {
    setKind(lookup?.kind ?? '')
    search.setInput(lookup?.search ?? '')
    setAction('')
    setPage(1)
  }
  const trace = (item: Entry) => {
    close()
    const lookup = { kind: item.kind, search: item.sourceId }
    if (runId) onTrace(lookup)
    else reset(lookup)
  }
  return <>
    <WorkspaceToolbar role="search" aria-label={t('entries')}>
      <SearchInput placeholder={t('search')} w="clamp(16rem, 24vw, 24rem)" maw="100%" value={search.input}
        loading={search.pending || query.isValidating} onChange={(event) => search.setInput(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') search.apply()
          if (event.key === 'Escape') search.setInput('')
        }} />
      <AppSelect appearance="toolbar" w={220} aria-label={t('kind')} placeholder={t('allKinds')}
        clearable filterActive={!!kind} value={kind || null}
        data={availableKinds.map((value) => ({ value, label: t(value) }))}
        onChange={(value) => { setKind(value ?? ''); search.apply() }} />
      <AppSelect appearance="toolbar" w={204} aria-label={t('action')} placeholder={t('allActions')}
        clearable filterActive={!!action} value={action || null}
        data={['issues', ...actions].map((value) => ({ value, label: t(value) }))}
        onChange={(value) => { setAction(value ?? ''); search.apply() }} />
      {filtered && <Button variant="light" h="var(--app-toolbar-field-size)" onClick={() => reset()}>
        {common('common.button.reset')}
      </Button>}
    </WorkspaceToolbar>
    <SyncRead query={query} />
    {rows?.length === 0 && <Empty appearance="compact" />}
    {!!rows?.length && <ScrollArea.Autosize mah="60vh" scrollbarSize={5} offsetScrollbars="present"
      classNames={{ content: adminTable.tableContent, viewport: adminTable.tableViewport }}>
      <BusinessTable variant="clickable" aria-label={t('entries')} stickyHeader layout="fixed" miw={860}>
        <Table.Thead><Table.Tr>
          {!runId && <Table.Th scope="col" w="13rem">{t('started')}</Table.Th>}
          <Table.Th scope="col" w="16%">{t('kind')}</Table.Th>
          <Table.Th scope="col" w="18%">{t('sourceCode')}</Table.Th>
          <Table.Th scope="col">{t('name')}</Table.Th>
          <Table.Th scope="col" w="14%">{t('action')}</Table.Th>
          <Table.Th scope="col">{t('reason')}</Table.Th>
        </Table.Tr></Table.Thead>
        <Table.Tbody>{rows.map(({ id, item }) => <Table.Tr key={id}>
          {!runId && <Table.Td>{time(item.startedAt)}<Text size="xs" c="dimmed" truncate>{t(item.mode)} · {item.runId}</Text></Table.Td>}
          <Table.Td>{t(item.kind)}{!runId && kindsByRules[item.rules].length > 1 && (
            <Text size="xs" c="dimmed">{runScope(item.rules)}</Text>
          )}</Table.Td>
          <Table.Td ff="monospace"><Text inherit truncate title={item.sourceCode || item.sourceId}>{item.sourceCode || item.sourceId}</Text></Table.Td>
          <Table.Td><TableTrigger onClick={() => select(id)}>{item.name || item.sourceId}</TableTrigger></Table.Td>
          <Table.Td>{t(item.action)}</Table.Td>
          <Table.Td><Text size="sm" lineClamp={2}>{item.reason || '—'}</Text></Table.Td>
        </Table.Tr>)}</Table.Tbody>
      </BusinessTable>
    </ScrollArea.Autosize>}
    {data?.total !== 0 && <ListFooter appearance="compact" pending={!data} total={data?.total ?? 0} pageSize={data?.pageSize}
      page={page} onPageChange={setPage}>{t('entryCount', { count: data?.total })}</ListFooter>}
    {selected && <EntryDialog item={selected.item} onClose={close} onTrace={() => trace(selected.item)} />}
  </>
}

const fieldLabels: Record<string, string> = {
  CreditCode: 'customers.credit_code', Industry: 'customers.industry', Address: 'customers.address', Notes: 'customers.notes',
  ChannelType: 'channels.channelType', Scale: 'channels.scale', MainVendors: 'channels.mainVendors',
  CooperationNeeds: 'channels.cooperationNeeds', CooperationOpportunities: 'channels.cooperationOpportunities',
  CooperationRecognition: 'channels.cooperationRecognition', Phone: 'suppliers.phone', Email: 'suppliers.email',
  Website: 'suppliers.website', Name: 'customerModules.name', Gender: 'customerModules.gender',
  Phones: 'customerModules.phone', Emails: 'customerModules.email', IsEmployed: 'customerModules.is_employed',
  Position: 'customerModules.position', Attitude: 'customerModules.attitude', CustomerId: 'directorySync.customer',
  ChannelId: 'directorySync.channel', FullName: 'directorySync.name',
}

function EntryDialog({ item, onClose, onTrace }: { item: Entry; onClose: () => void; onTrace: () => void }) {
  const { t, time, runScope } = useSyncLabels()
  const { t: label } = useTranslation()
  const fieldLabel = (field: string) => {
    if ((item.kind === 'project' || item.kind === 'salesOrder') && field === 'Name') return t('name')
    return fieldLabels[field] ? label(fieldLabels[field]) : field
  }
  const show = (field: string, value: string | null) => {
    if (!value) return '—'
    if (field === 'ChannelType') return label(`channels.types.${value}`, { defaultValue: value })
    if (field === 'Gender') return label(`customerModules.${value}`, { defaultValue: value })
    return value
  }
  return <RecordDialog title={item.name || item.sourceId} size="xl" onClose={onClose}
    fields={[
      { label: t('runId'), value: item.runId }, { label: t('started'), value: time(item.startedAt) },
      { label: t('runScope'), value: runScope(item.rules) }, { label: t('mode'), value: t(item.mode) },
      { label: t('kind'), value: t(item.kind) }, { label: t('action'), value: t(item.action) },
      { label: t('sourceCode'), value: item.sourceCode }, { label: t('sourceId'), value: item.sourceId },
      { label: t('modified'), value: time(item.sourceModifiedAt) }, { label: t('targetId'), value: item.targetId },
    ]}
    actions={<Button variant="light" onClick={onTrace}>{t('trace')}</Button>}>
    {item.reason && <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t('reason')} · {item.reason}</Text>}
    {item.changes.length > 0 && <BusinessTable aria-label={t('sourceChanges')} layout="fixed" style={{ whiteSpace: 'pre-wrap' }}>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col" w="24%">{t('field')}</Table.Th>
        <Table.Th scope="col">{t('before')}</Table.Th>
        <Table.Th scope="col">{t('after')}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{item.changes.map(({ field, before, after }, index) => <Table.Tr key={`${field}-${index}`}>
        <Table.Td>{fieldLabel(field)}</Table.Td>
        <Table.Td>{show(field, before)}</Table.Td><Table.Td>{show(field, after)}</Table.Td>
      </Table.Tr>)}</Table.Tbody>
    </BusinessTable>}
  </RecordDialog>
}
