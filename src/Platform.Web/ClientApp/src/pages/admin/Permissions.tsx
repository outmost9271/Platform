import { Alert, Button, Group, ScrollArea, Stack, Table, Text, TextInput, Title } from '@mantine/core'
import { mdiMagnify } from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AdminPage } from '@Components/admin/AdminPage'
import api from '@Api'
import adminTable from '@Styles/AdminListTable.module.css'
import controls from '@Styles/OrganizationControls.module.css'

const Permissions: FC = () => {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const { data, error, isLoading, isValidating, mutate } = api.admin.useAdminPermissions({
    refreshInterval: 0,
    shouldRetryOnError: false,
  })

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

  return (
    <AdminPage head={<Title order={2}>{t('admin.tab.permissions')}</Title>} isLoading={isLoading}>
      <Stack gap="md" w="100%" miw={0} mt="xs">
        <Stack gap="sm">
          <Text c="dimmed" size="sm">
            {t('admin.permissions.description')}
          </Text>
          {error ? (
            <Alert color="red" role="alert">
              <Group justify="space-between">
                <Text size="sm">{t('admin.permissions.fetch_failed')}</Text>
                <Button variant="default" size="xs" loading={isValidating} onClick={() => void mutate()}>
                  {t('common.button.retry')}
                </Button>
              </Group>
            </Alert>
          ) : (
            <TextInput
              classNames={{ input: controls.input, section: controls.section }}
              maw={440}
              aria-label={t('admin.permissions.search')}
              placeholder={t('admin.permissions.search')}
              leftSection={<Icon path={mdiMagnify} size={0.8} />}
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
          )}
        </Stack>

        {data && (
          <Stack gap={0}>
            <ScrollArea.Autosize mah="max(240px, calc(100dvh - 300px))" scrollbarSize={5} offsetScrollbars="present">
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
                    <Table.Th>{t('admin.permissions.name')}</Table.Th>
                    <Table.Th>{t('admin.permissions.code')}</Table.Th>
                    <Table.Th>{t('admin.permissions.module')}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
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
                  {rows.length === 0 && (
                    <Table.Tr>
                      <Table.Td colSpan={3} ta="center" c="dimmed" py="xl">
                        {t(data.length === 0 ? 'admin.permissions.empty' : 'admin.permissions.no_results')}
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Table.Tbody>
              </Table>
            </ScrollArea.Autosize>
            <Text role="status" size="sm" c="dimmed" px="md" py="sm">
              {t('admin.permissions.count', { count: rows.length })}
            </Text>
          </Stack>
        )}
      </Stack>
    </AdminPage>
  )
}

export default Permissions
