import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Checkbox,
  Group,
  Loader,
  ScrollArea,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  ThemeIcon,
  Title,
  Tooltip,
} from '@mantine/core'
import { useModals } from '@mantine/modals'
import { showNotification } from '@mantine/notifications'
import { mdiAccountKeyOutline, mdiDeleteOutline, mdiMagnify, mdiPencilOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { AdminPage } from '@Components/admin/AdminPage'
import { DepartmentSelect } from '@Components/admin/DepartmentSelect'
import { ALL_DEPARTMENTS, DepartmentTree, UNASSIGNED_DEPARTMENT } from '@Components/admin/DepartmentTree'
import { RoleGroupForm } from '@Components/admin/RoleGroupForm'
import { subtreeIds } from '@Utils/Organization'
import { showErrorMsg } from '@Utils/Shared'
import api, { BusinessRoleModel, RoleGroupModel } from '@Api'
import adminTable from '@Styles/AdminListTable.module.css'
import controls from '@Styles/OrganizationControls.module.css'
import classes from '@Styles/Users.module.css'

const catalogOptions = { refreshInterval: 0, shouldRetryOnError: false }

interface RoleFormProps {
  groups: RoleGroupModel[]
  activeGroupId: string | null
  role?: BusinessRoleModel
  onClose: () => void
  onSaved: (role: BusinessRoleModel) => void
}

const RoleForm: FC<RoleFormProps> = ({ groups, activeGroupId, role, onClose, onSaved }) => {
  const { t } = useTranslation()
  const [name, setName] = useState(role?.name ?? '')
  const [groupId, setGroupId] = useState(role ? (role.groupId ?? null) : activeGroupId)
  const [permissions, setPermissions] = useState(role?.permissions ?? [])
  const [saving, setSaving] = useState(false)
  const catalog = api.admin.useAdminPermissions(catalogOptions)

  const save = async () => {
    if (!name.trim() || !catalog.data || catalog.error || saving) return
    setSaving(true)
    try {
      const { data } = await api.admin.adminSaveRole({ name: name.trim(), permissions, groupId }, role?.id)
      onSaved(data)
      showNotification({ color: 'teal', message: t('admin.roles.saved') })
      onClose()
    } catch (error) {
      showErrorMsg(error, t)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DraggableModal
      opened
      onClose={saving ? () => undefined : onClose}
      busy={saving}
      size="lg"
      title={t(role ? 'admin.roles.edit' : 'admin.roles.add')}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Stack>
          <TextInput
            required
            maxLength={128}
            label={t('admin.roles.name')}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <DepartmentSelect
            roleGroups
            clearable
            departments={groups}
            label={t('admin.roleGroups.role_group')}
            value={groupId}
            onChange={setGroupId}
          />
          {catalog.error ? (
            <Alert color="red" role="alert">
              <Group justify="space-between">
                <Text size="sm">{t('admin.permissions.fetch_failed')}</Text>
                <Button
                  variant="default"
                  size="xs"
                  loading={catalog.isValidating}
                  onClick={() => void catalog.mutate()}
                >
                  {t('common.button.retry')}
                </Button>
              </Group>
            </Alert>
          ) : catalog.data ? (
            <Checkbox.Group label={t('admin.roles.permissions')} value={permissions} onChange={setPermissions}>
              <ScrollArea.Autosize mah={280} offsetScrollbars="present" scrollbarSize={5}>
                <Stack gap="xs" mt="xs" p={4}>
                  {catalog.data.map((code) => (
                    <Checkbox
                      key={code}
                      value={code}
                      label={t(`admin.permissions.names.${code.replaceAll('.', '_')}`, { defaultValue: code })}
                      description={code}
                    />
                  ))}
                  {catalog.data.length === 0 && (
                    <Text c="dimmed" size="sm">
                      {t('admin.permissions.empty')}
                    </Text>
                  )}
                </Stack>
              </ScrollArea.Autosize>
            </Checkbox.Group>
          ) : (
            <Loader size="sm" />
          )}
          <Group justify="flex-end" data-form-actions>
            <Button variant="default" onClick={onClose}>
              {t('common.modal.cancel')}
            </Button>
            <Button type="submit" loading={saving} disabled={!name.trim() || !catalog.data || !!catalog.error}>
              {t('admin.button.save')}
            </Button>
          </Group>
        </Stack>
      </form>
    </DraggableModal>
  )
}

const Roles: FC = () => {
  const { t, i18n } = useTranslation()
  const permissionList = new Intl.ListFormat(i18n.resolvedLanguage)
  const modals = useModals()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<BusinessRoleModel | 'new' | null>(null)
  const [selected, setSelected] = useState(ALL_DEPARTMENTS)
  const [editingGroup, setEditingGroup] = useState<RoleGroupModel | 'new' | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const { data, error, isLoading, isValidating, mutate } = api.admin.useAdminRoles(catalogOptions)
  const groups = api.admin.useAdminRoleGroups(catalogOptions)
  const root = groups.data?.find((group) => !group.parentId)
  const active = groups.data?.find((group) => group.id === selected)
  const unassigned = selected === UNASSIGNED_DEPARTMENT
  const activeId = active?.id ?? (unassigned ? UNASSIGNED_DEPARTMENT : ALL_DEPARTMENTS)
  const unassignedLabel = t('admin.content.departments.unassigned')
  const scopeName = active?.name ?? (unassigned ? unassignedLabel : t('admin.roleGroups.all'))
  const visibleGroupIds = active ? subtreeIds(groups.data ?? [], active.id) : null
  const counts = new Map<string, number>()
  for (const role of data ?? []) {
    const id = role.groupId
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const tree = (groups.data ?? []).map((group) => ({ ...group, memberCount: counts.get(group.id) ?? 0 }))
  const groupNames = new Map(tree.map((group) => [group.id, group.name]))
  const rows = (data ?? []).filter(
    (role) =>
      (unassigned ? !role.groupId : !visibleGroupIds || (!!role.groupId && visibleGroupIds.has(role.groupId))) &&
      role.name.toLowerCase().includes(search.trim().toLowerCase())
  )

  const removeGroup = (group: RoleGroupModel) => {
    modals.openConfirmModal({
      title: t('admin.roleGroups.delete'),
      children: <Text size="sm">{t('admin.roleGroups.delete_confirm', { name: group.name })}</Text>,
      labels: { confirm: t('common.modal.confirm'), cancel: t('common.modal.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        try {
          await api.admin.adminDeleteRoleGroup(group.id)
          await groups.mutate((items) => items?.filter(({ id }) => id !== group.id))
        } catch (error) {
          showErrorMsg(error, t)
        }
      },
    })
  }

  const remove = (role: BusinessRoleModel) => {
    modals.openConfirmModal({
      title: t('admin.roles.delete'),
      children: <Text size="sm">{t('admin.roles.delete_confirm', { name: role.name })}</Text>,
      labels: { confirm: t('common.modal.confirm'), cancel: t('common.modal.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        setDeleting(role.id)
        try {
          await api.admin.adminDeleteRole(role.id)
          await mutate((roles) => roles?.filter(({ id }) => id !== role.id))
          showNotification({ color: 'teal', message: t('admin.roles.deleted') })
        } catch (error) {
          showErrorMsg(error, t)
        } finally {
          setDeleting(null)
        }
      },
    })
  }

  const updateList = (saved: BusinessRoleModel) => {
    void mutate((roles) =>
      [...(roles ?? []).filter(({ id }) => id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name))
    )
  }

  return (
    <AdminPage
      head={<Title order={2}>{t('admin.tab.roles')}</Title>}
      headProps={{ h: 'auto', className: classes.pageHeading }}
    >
      <Box className={classes.workspace}>
        <DepartmentTree
          variant="roleGroups"
          isLoading={!groups.data && groups.isLoading}
          departments={tree}
          selectedId={activeId}
          onSelect={setSelected}
          onCreate={() => setEditingGroup('new')}
          onEdit={setEditingGroup}
          onDelete={removeGroup}
        />
        <Box className={classes.content}>
          <Box component="header" className={classes.scopeHeader}>
            <Group justify="space-between" wrap="nowrap">
              <Group gap="sm" wrap="nowrap" className={classes.scopeIdentity}>
                <ThemeIcon size={40} variant="transparent" className={classes.scopeIcon}>
                  <Icon path={mdiAccountKeyOutline} size={1.3} />
                </ThemeIcon>
                <Box className={classes.scopeText}>
                  <Title order={3} title={scopeName}>
                    {scopeName}
                  </Title>
                </Box>
              </Group>
              <Button
                className={classes.addEmployee}
                disabled={!root}
                leftSection={<Icon path={mdiPlus} size={0.85} />}
                onClick={() => setEditing('new')}
              >
                {t('admin.roles.add')}
              </Button>
            </Group>
          </Box>
          <Box className={classes.employeeList}>
            <Stack gap="sm" className={classes.toolbar}>
              <TextInput
                classNames={{ input: controls.input, section: controls.section }}
                maw={440}
                aria-label={t('admin.roles.search')}
                placeholder={t('admin.roles.search')}
                leftSection={<Icon path={mdiMagnify} size={0.8} />}
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
              />
              {(error || groups.error) && (
                <Alert color="red" role="alert">
                  <Group justify="space-between">
                    <Text size="sm">{t('admin.roles.fetch_failed')}</Text>
                    <Button
                      variant="default"
                      size="xs"
                      loading={isValidating || groups.isValidating}
                      onClick={() => void Promise.allSettled([mutate(), groups.mutate()])}
                    >
                      {t('common.button.retry')}
                    </Button>
                  </Group>
                </Alert>
              )}
            </Stack>
            {(!data || !groups.data) && (isLoading || groups.isLoading) && (
              <Skeleton animate={false} h={112} mt="sm" aria-busy="true" />
            )}
            {data && groups.data && (
              <>
                <ScrollArea className={classes.tableScroll} scrollbarSize={5} offsetScrollbars="present">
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
                        <Table.Th w="25%">{t('admin.roles.name')}</Table.Th>
                        <Table.Th w="25%">{t('admin.roleGroups.role_group')}</Table.Th>
                        <Table.Th>{t('admin.roles.permissions')}</Table.Th>
                        <Table.Th ta="right" w={100}>
                          {t('common.label.actions')}
                        </Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {rows.map((role) => (
                        <Table.Tr key={role.id} aria-busy={deleting === role.id || undefined}>
                          <Table.Td>
                            <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
                              {role.name}
                            </Text>
                          </Table.Td>
                          <Table.Td>
                            <Text size="sm" c="dimmed" truncate>
                              {role.groupId ? (groupNames.get(role.groupId) ?? '—') : unassignedLabel}
                            </Text>
                          </Table.Td>
                          <Table.Td>
                            <Text size="sm" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
                              {role.permissions.length > 0
                                ? permissionList.format(
                                    role.permissions.map((code) =>
                                      t(`admin.permissions.names.${code.replaceAll('.', '_')}`, { defaultValue: code })
                                    )
                                  )
                                : t('admin.roles.none')}
                            </Text>
                          </Table.Td>
                          <Table.Td>
                            <Group gap="xs" justify="flex-end" wrap="nowrap">
                              <Tooltip label={t('admin.roles.edit')}>
                                <ActionIcon
                                  aria-label={t('admin.roles.edit')}
                                  color="blue"
                                  disabled={deleting === role.id}
                                  onClick={() => setEditing(role)}
                                >
                                  <Icon path={mdiPencilOutline} size={0.85} />
                                </ActionIcon>
                              </Tooltip>
                              <Tooltip label={t('admin.roles.delete')}>
                                <ActionIcon
                                  aria-label={t('admin.roles.delete')}
                                  color="alert"
                                  loading={deleting === role.id}
                                  disabled={deleting !== null}
                                  onClick={() => remove(role)}
                                >
                                  <Icon path={mdiDeleteOutline} size={0.85} />
                                </ActionIcon>
                              </Tooltip>
                            </Group>
                          </Table.Td>
                        </Table.Tr>
                      ))}
                      {rows.length === 0 && (
                        <Table.Tr>
                          <Table.Td colSpan={4} ta="center" c="dimmed" py="xl">
                            {t(data.length ? 'admin.roles.no_results' : 'admin.roles.empty')}
                          </Table.Td>
                        </Table.Tr>
                      )}
                    </Table.Tbody>
                  </Table>
                </ScrollArea>
                <Text role="status" size="sm" c="dimmed" px="md" py="sm">
                  {t('admin.roles.count', { count: rows.length })}
                </Text>
              </>
            )}
          </Box>
        </Box>
      </Box>
      {editingGroup && root && groups.data && (
        <RoleGroupForm
          groups={groups.data}
          activeId={active?.id ?? root.id}
          group={editingGroup === 'new' ? undefined : editingGroup}
          onClose={() => setEditingGroup(null)}
          onSaved={(group) => {
            setSelected(group.id)
            void groups.mutate((items) => [...(items ?? []).filter(({ id }) => id !== group.id), group])
          }}
        />
      )}
      {editing && root && groups.data && (
        <RoleForm
          groups={groups.data}
          activeGroupId={active?.id ?? null}
          role={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={updateList}
        />
      )}
    </AdminPage>
  )
}

export default Roles
