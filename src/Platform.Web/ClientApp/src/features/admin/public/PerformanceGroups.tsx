import { Button, ScrollArea, Stack, Table } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { loadModule } from '@Shared/api/moduleApi'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { SearchInput } from '@Shared/ui/SearchInput'
import { groupsUrl, type GroupDirectory, type PerformanceGroup } from '../api/performanceGroups'
import { withAdminPage } from '../components/AdminPage'
import { PerformanceGroupEditor } from '../components/PerformanceGroupEditor'
import { WithAdminTab } from '../components/WithAdminTab'
import { adminAccessDenied, useAdminReadOptions } from '../hooks/useAdminReadOptions'
import adminTable from '../AdminListTable.module.css'

function PerformanceGroups() {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'admin.performanceGroups' })
  const { t: common } = useTranslation()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<PerformanceGroup | 'new'>()
  const [denied, setDenied] = useState<unknown>()
  const close = () => setEditing(undefined)
  const options = useAdminReadOptions(close)
  const { data: directory, error, isValidating, mutate } = useSWR<GroupDirectory>(denied ? null : groupsUrl, loadModule<GroupDirectory>, {
    ...options,
    onError: (reason, key) => {
      if (adminAccessDenied(reason)) setDenied(reason)
      options.onError(reason, key)
    },
  })
  const refresh = () => void mutate()
  if (denied || adminAccessDenied(error)) return <WithAdminTab><ReadError error={denied || error} retry={refresh} /></WithAdminTab>
  const revoke = (reason: unknown) => {
    close()
    setDenied(reason)
    void mutate(undefined, { revalidate: false })
  }
  const saved = (group: PerformanceGroup) => {
    if (editing === 'new') setSearch('')
    close()
    notifications.show({ color: 'teal', message: t('saved') })
    void mutate((current) => current && {
      ...current, groups: [...current.groups.filter(({ id }) => id !== group.id), group],
    })
  }
  const users = new Map(directory?.users.map(({ id, name, userName }) => {
    const suffix = userName && userName !== name ? common('admin.content.users.account_suffix', { account: userName }) : ''
    return [id, name + suffix] as const
  }))
  const label = (id: string) => users.get(id) ?? t('unavailable')
  const list = new Intl.ListFormat(i18n.resolvedLanguage)
  const keyword = search.trim().toLowerCase()
  const rows = directory?.groups.filter((group) => !keyword || group.name.toLowerCase().includes(keyword) ||
    [group.leaderId, ...group.memberIds, ...group.reviewerIds].some((id) => label(id).toLowerCase().includes(keyword)))
  const original = editing === 'new' ? undefined : editing
  const disabled = !directory?.requestToken || !!error

  return <WithAdminTab>
    <Stack className={adminTable.viewport} gap="md" mih={320}>
      <WorkspaceToolbar actions={
        <Button h="var(--app-toolbar-field-size)" leftSection={<Icon path={mdiPlus} size={0.85} />}
          disabled={disabled} onClick={() => setEditing('new')}>{t('add')}</Button>
      }>
        <SearchInput w={360} aria-label={t('search')} placeholder={t('search')} value={search}
          onChange={(event) => setSearch(event.currentTarget.value)} />
        <RefreshButton label={common('common.button.refresh')} loading={isValidating} onClick={refresh} />
      </WorkspaceToolbar>
      {error ? <ReadError error={error} loading={isValidating} retry={refresh} /> : !directory && <WorkspacePending />}
      {rows && (rows.length ? <ScrollArea.Autosize mih={0} mah="100%" scrollbarSize={5} offsetScrollbars="present"
        classNames={{ content: adminTable.tableContent, viewport: adminTable.tableViewport }}>
        <BusinessTable variant="clickable" layout="fixed" miw={680} stickyHeader>
          <Table.Thead>
            <Table.Tr>
              <Table.Th scope="col" w="22%">{t('name')}</Table.Th>
              <Table.Th scope="col" w="20%">{t('leader')}</Table.Th>
              <Table.Th scope="col" w="33%">{t('members')}</Table.Th>
              <Table.Th scope="col">{t('reviewers')}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((group) => <Table.Tr key={group.id}>
              <Table.Td><TableTrigger disabled={disabled} onClick={() => setEditing(group)}>{group.name}</TableTrigger></Table.Td>
              <Table.Td>{label(group.leaderId)}</Table.Td>
              <Table.Td>{list.format(group.memberIds.map(label)) || '—'}</Table.Td>
              <Table.Td>{list.format(group.reviewerIds.map(label))}</Table.Td>
            </Table.Tr>)}
          </Table.Tbody>
        </BusinessTable>
      </ScrollArea.Autosize> : <Empty appearance="panel" description={keyword ? common('admin.content.nothing_found') : t('empty')} />)}
    </Stack>
    {editing && directory && <PerformanceGroupEditor original={original} users={users} token={directory.requestToken}
      changed={!!original && directory.groups.find(({ id }) => id === original.id)?.version !== original.version}
      onClose={close} onSaved={saved} onDenied={revoke} refresh={refresh} />}
  </WithAdminTab>
}

export default withAdminPage(PerformanceGroups)
