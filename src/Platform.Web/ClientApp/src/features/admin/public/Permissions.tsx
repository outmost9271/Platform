import { Loader, ScrollArea, Stack, Table, Text } from '@mantine/core'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { withAdminPage } from '../components/AdminPage'
import { WithAdminTab } from '../components/WithAdminTab'
import { adminAccessDenied, useAdminReadOptions } from '../hooks/useAdminReadOptions'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { SearchInput } from '@Shared/ui/SearchInput'
import { readPhase } from '@Shared/utils/readPhase'
import api from '@Api'
import adminTable from '../AdminListTable.module.css'

const Permissions: FC = () => {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const { data: catalog, error, isValidating, mutate } = api.admin.useAdminPermissions(useAdminReadOptions())
  const data = adminAccessDenied(error) ? undefined : catalog
  const keyword = search.trim().toLowerCase()
  const rows = (data ?? [])
    .map((code) => {
      const moduleCode = code.split('.')[0]
      return {
        code,
        moduleCode,
        module: t(`admin.permissions.modules.${moduleCode}`, { defaultValue: moduleCode }),
        name: t(`admin.permissions.names.${code.replaceAll('.', '_')}`, { defaultValue: code }),
      }
    })
    .filter(({ code, module, moduleCode, name }) =>
      [code, module, moduleCode, name].some((value) => value.toLowerCase().includes(keyword))
    )
  const phase = readPhase({ hasData: !!data, empty: rows.length === 0, error, validating: isValidating })

  return (
    <WithAdminTab>
      <Stack className={adminTable.viewport} gap="md" mih={320}>
        <WorkspaceToolbar>
          <SearchInput
            w="100%"
            maw={440}
            aria-label={t('admin.permissions.search')}
            placeholder={t('admin.permissions.search')}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        </WorkspaceToolbar>
        <Stack gap={0} mih={0}>
          <ScrollArea.Autosize mih={0} mah="100%" scrollbarSize={5} offsetScrollbars="present"
            classNames={{ viewport: adminTable.tableViewport }}>
            <Table
              className={adminTable.table}
              miw={560}
              verticalSpacing="sm"
              horizontalSpacing="md"
              withTableBorder={false}
              withColumnBorders={false}
              withRowBorders={false}
              stickyHeader
              striped
              highlightOnHover
            >
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">{t('admin.permissions.name')}</Table.Th>
                  <Table.Th scope="col">{t('admin.permissions.code')}</Table.Th>
                  <Table.Th scope="col">{t('admin.permissions.module')}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {error && (
                  <Table.Tr>
                    <Table.Td colSpan={3}>
                      <RetryNotice loading={isValidating} onRetry={() => void mutate()} retryLabel={t('common.button.retry')}>
                        {t('admin.permissions.fetch_failed')}
                      </RetryNotice>
                    </Table.Td>
                  </Table.Tr>
                )}
                {phase === 'pending' && (
                  <Table.Tr>
                    <Table.Td colSpan={3} ta="center">
                      <PendingRegion minHeight={120}><Loader size="sm" /></PendingRegion>
                    </Table.Td>
                  </Table.Tr>
                )}
                {rows.map(({ code, name, module }) => (
                  <Table.Tr key={code}>
                    <Table.Td>
                      <Text size="sm" fw={600}>
                        {name}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text component="code" size="sm" ff="monospace" c="dimmed">
                        {code}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" c="dimmed">
                        {module}
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                ))}
                {data && rows.length === 0 && (
                  <Table.Tr>
                    <Table.Td colSpan={3} ta="center" c="dimmed" py="xl">
                      {t(data.length === 0 ? 'admin.permissions.empty' : 'admin.permissions.no_results')}
                    </Table.Td>
                  </Table.Tr>
                )}
              </Table.Tbody>
            </Table>
          </ScrollArea.Autosize>
          <Text role="status" size="sm" c="dimmed" px="md" py="sm" aria-hidden={!data}>
            {data ? t('admin.permissions.count', { count: rows.length }) : '\u00a0'}
          </Text>
        </Stack>
      </Stack>
    </WithAdminTab>
  )
}

export default withAdminPage(Permissions)
