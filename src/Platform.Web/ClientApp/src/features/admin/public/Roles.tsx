import {
  Box,
  Button,
  Checkbox,
  Loader,
  ScrollArea,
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
import { mdiAccountKeyOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import misc from '@Shared/styles/Misc.module.css'
import { BusinessTable, RecordDialog, TableTrigger } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { withAdminPage } from '../components/AdminPage'
import { WithAdminTab } from '../components/WithAdminTab'
import { adminAccessDenied, useAdminReadOptions } from '../hooks/useAdminReadOptions'
import { DepartmentSelect } from '../components/DepartmentSelect'
import { ALL_DEPARTMENTS, DepartmentTree, UNASSIGNED_DEPARTMENT } from '../components/DepartmentTree'
import { RoleGroupForm } from '../components/RoleGroupForm'
import { namedTreePaths, subtreeIds } from '../model/Organization'
import { showErrorMsg } from '@Shared/api/clientErrors'
import api, { BusinessRoleModel, RoleGroupModel } from '@Api'
import adminTable from '../AdminListTable.module.css'
import { ConfirmRowAction, useActionConfirmation } from '@Shared/ui/ConfirmRowAction'
import { FormActions } from '@Shared/ui/FormActions'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { RowAction } from '@Shared/ui/RowAction'
import { SearchInput } from '@Shared/ui/SearchInput'
import classes from '../Users.module.css'

const pathTooltip = {
  multiline: true,
  maw: 360,
  style: { overflowWrap: 'anywhere' },
  events: { hover: true, focus: true, touch: false },
} as const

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
  const catalog = api.admin.useAdminPermissions(useAdminReadOptions())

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
      closeButtonProps={{ disabled: saving }}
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
            <RetryNotice loading={catalog.isValidating} onRetry={() => void catalog.mutate()} retryLabel={t('common.button.retry')}>
              {t('admin.permissions.fetch_failed')}
            </RetryNotice>
          ) : catalog.data ? (
            <Checkbox.Group label={t('admin.roles.permissions')} value={permissions} onChange={setPermissions}>
              <ScrollArea.Autosize mah="min(280px, 36dvh)" offsetScrollbars="present" scrollbarSize={5}
                classNames={{ content: classes.choiceContent }}>
                <Stack gap="sm" mt="xs" p={4}>
                  {catalog.data.map((code) => (
                    <Checkbox
                      key={code}
                      value={code}
                      label={t(`admin.permissions.names.${code.replaceAll('.', '_')}`, { defaultValue: code })}
                      description={code}
                      classNames={{ description: misc.ffmono }}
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
            <PendingRegion minHeight={240}><Loader size="sm" /></PendingRegion>
          )}
          <FormActions onCancel={onClose} cancelLabel={t('common.modal.cancel')} submitLabel={t('admin.button.save')}
            saving={saving} submitDisabled={!name.trim() || !catalog.data || !!catalog.error} />
        </Stack>
      </form>
    </DraggableModal>
  )
}

const Roles: FC = () => {
  const { t, i18n } = useTranslation()
  const permissionList = new Intl.ListFormat(i18n.resolvedLanguage)
  const formatPermissions = (role: BusinessRoleModel) => role.permissions.length
    ? permissionList.format(role.permissions.map((code) =>
        t(`admin.permissions.names.${code.replaceAll('.', '_')}`, { defaultValue: code })
      ))
    : t('admin.roles.none')
  const confirmAction = useActionConfirmation()
  const { modals } = useModals()
  const [search, setSearch] = useState('')
  const [selectedRoleId, setSelectedRoleId] = useState<string>()
  const [editing, setEditing] = useState<'edit' | 'new' | null>(null)
  const [selected, setSelected] = useState(ALL_DEPARTMENTS)
  const [editingGroup, setEditingGroup] = useState<RoleGroupModel | 'new' | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const catalogOptions = useAdminReadOptions(() => {
    setSelectedRoleId(undefined)
    setEditing(null)
    setEditingGroup(null)
  })
  const { data, error, isValidating, mutate } = api.admin.useAdminRoles(catalogOptions)
  const groups = api.admin.useAdminRoleGroups(catalogOptions)
  const denied = adminAccessDenied(error) || adminAccessDenied(groups.error)
  const groupData = denied ? undefined : groups.data
  const ready = !!data && !!groupData
  const root = groupData?.find((group) => !group.parentId)
  const active = groupData?.find((group) => group.id === selected)
  const unassigned = selected === UNASSIGNED_DEPARTMENT
  const activeId = active?.id ?? (unassigned ? UNASSIGNED_DEPARTMENT : ALL_DEPARTMENTS)
  const unassignedLabel = t('admin.content.departments.unassigned')
  const scopeName = active?.name ?? (unassigned ? unassignedLabel : t('admin.roleGroups.all'))
  const visibleGroupIds = active ? subtreeIds(groupData ?? [], active.id) : null
  const counts = new Map<string, number>()
  for (const role of data ?? []) {
    const id = role.groupId
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const tree = (groupData ?? []).map((group) => ({ ...group, memberCount: data ? (counts.get(group.id) ?? 0) : undefined }))
  const groupNames = new Map(tree.map((group) => [group.id, group.name]))
  const paths = useMemo(() => new Map(namedTreePaths(groupData ?? []).map(({ id, label }) => [id, label])), [groupData])
  const rows = (ready ? data : []).filter(
    (role) =>
      (unassigned ? !role.groupId : !visibleGroupIds || (!!role.groupId && visibleGroupIds.has(role.groupId))) &&
      role.name.toLowerCase().includes(search.trim().toLowerCase())
  )

  const selectedRole = rows.find(({ id }) => id === selectedRoleId)
  if (selectedRoleId && !selectedRole) setSelectedRoleId(undefined)
  if (editing === 'edit' && (!selectedRole || !root)) setEditing(null)
  // A provider confirmation can outlive the record or the admin page.
  const currentRole = useRef<BusinessRoleModel | undefined>(undefined)
  useLayoutEffect(() => {
    currentRole.current = selectedRole
    return () => { currentRole.current = undefined }
  }, [selectedRole])

  const removeGroup = (group: RoleGroupModel) => {
    confirmAction({
      action: 'delete',
      title: t('admin.roleGroups.delete'),
      message: t('admin.roleGroups.delete_confirm', { name: group.name }),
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

  const remove = async (role: BusinessRoleModel) => {
    if (role !== currentRole.current) return
    setDeleting(role.id)
    try {
      await api.admin.adminDeleteRole(role.id)
      setSelectedRoleId(undefined)
      await mutate((roles) => roles?.filter(({ id }) => id !== role.id))
      showNotification({ color: 'teal', message: t('admin.roles.deleted') })
    } catch (error) {
      showErrorMsg(error, t)
    } finally {
      setDeleting(null)
    }
  }

  const updateList = (saved: BusinessRoleModel) => {
    void mutate((roles) =>
      [...(roles ?? []).filter(({ id }) => id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name))
    )
  }

  return (
    <WithAdminTab>
      <Box className={classes.workspace}>
        <DepartmentTree
          variant="roleGroups"
          paths={paths}
          isLoading={!groupData && !groups.error && !denied}
          failed={!!groups.error || denied}
          departments={tree}
          selectedId={activeId}
          onSelect={setSelected}
          onCreate={() => setEditingGroup('new')}
          onEdit={setEditingGroup}
          onDelete={removeGroup}
        />
        <Box className={classes.content}>
          <Box component="header" className={classes.scopeHeader}>
            <ThemeIcon size={40} variant="transparent">
              <Icon path={mdiAccountKeyOutline} size={1.3} />
            </ThemeIcon>
            <Tooltip {...pathTooltip} label={paths.get(activeId)} disabled={!active}>
              <Title order={3} tabIndex={active ? 0 : undefined}>{scopeName}</Title>
            </Tooltip>
            <Button
              h="var(--app-toolbar-field-size)"
              disabled={!root}
              leftSection={<Icon path={mdiPlus} size={0.85} />}
              onClick={() => setEditing('new')}
            >
              {t('admin.roles.add')}
            </Button>
          </Box>
          <Box className={classes.employeeList}>
            <WorkspaceToolbar className={classes.toolbar}>
              <SearchInput
                w="100%"
                maw={440}
                aria-label={t('admin.roles.search')}
                placeholder={t('admin.roles.search')}
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
              />
              {(error || groups.error) && (
                <RetryNotice className={misc.w100} loading={isValidating || groups.isValidating} retryLabel={t('common.button.retry')}
                  onRetry={() => void Promise.allSettled([mutate(), groups.mutate()])}>
                  {t('admin.roles.fetch_failed')}
                </RetryNotice>
              )}
            </WorkspaceToolbar>
            <ScrollArea className={classes.tableScroll} scrollbarSize={5} offsetScrollbars="present"
              classNames={{ content: adminTable.tableContent, viewport: adminTable.tableViewport }}>
              <BusinessTable variant="clickable" layout="fixed" miw={560} stickyHeader>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th scope="col" w="25%">{t('admin.roles.name')}</Table.Th>
                    <Table.Th scope="col" w="25%">{t('admin.roleGroups.role_group')}</Table.Th>
                    <Table.Th scope="col">{t('admin.roles.permissions')}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {!ready && !error && !groups.error && (
                    <Table.Tr>
                      <Table.Td colSpan={3} ta="center" py="lg">
                        <PendingRegion minHeight={72}><Loader size="sm" /></PendingRegion>
                      </Table.Td>
                    </Table.Tr>
                  )}
                  {rows.map((item) => {
                    const path = item.groupId ? paths.get(item.groupId) : undefined
                    return (
                      <Tooltip key={item.id} {...pathTooltip} label={path} disabled={!path}>
                        <Table.Tr aria-busy={deleting === item.id || undefined}>
                          <Table.Td>
                            <TableTrigger aria-label={item.name} onClick={() => setSelectedRoleId(item.id)}>
                              <Text span display="block" inherit truncate>{item.name}</Text>
                            </TableTrigger>
                          </Table.Td>
                          <Table.Td>
                            <Text size="sm" c="dimmed" truncate>
                              {item.groupId ? groupNames.get(item.groupId) ?? '—' : unassignedLabel}
                            </Text>
                          </Table.Td>
                          <Table.Td>
                            <Text size="sm" c={item.permissions.length ? undefined : 'dimmed'} lineClamp={2}>
                              {formatPermissions(item)}
                            </Text>
                          </Table.Td>
                        </Table.Tr>
                      </Tooltip>
                    )
                  })}
                  {ready && rows.length === 0 && (
                    <Table.Tr>
                      <Table.Td colSpan={3} py={0}>
                        <Empty appearance="panel" mdiPath={mdiAccountKeyOutline}
                          description={t(data.length ? 'admin.roles.no_results' : 'admin.roles.empty')} />
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Table.Tbody>
              </BusinessTable>
            </ScrollArea>
            <Text role="status" size="sm" fw={500} c="dimmed" px="md" py="sm" aria-hidden={!ready}>
              {ready ? t(active ? 'admin.roles.subtree_count' : 'admin.roles.count', { count: rows.length }) : '\u00a0'}
            </Text>
          </Box>
        </Box>
      </Box>
      {selectedRole && (
        <RecordDialog
          title={selectedRole.name}
          onClose={() => setSelectedRoleId(undefined)}
          paused={editing === 'edit' || modals.length > 0}
          busy={deleting === selectedRole.id}
          fields={[
            {
              label: t('admin.roleGroups.role_group'),
              value: selectedRole.groupId ? paths.get(selectedRole.groupId) ?? '—' : unassignedLabel,
            },
            { label: t('admin.roles.permissions'), value: formatPermissions(selectedRole) },
          ]}
          actions={<>
            <RowAction action="edit" label={t('admin.roles.edit')} disabled={!root || deleting === selectedRole.id}
              onClick={() => setEditing('edit')} />
            <ConfirmRowAction action="delete" label={t('admin.roles.delete')}
              message={t('admin.roles.delete_confirm', { name: selectedRole.name })}
              loading={deleting === selectedRole.id} disabled={deleting !== null} onConfirm={() => remove(selectedRole)} />
          </>}
        />
      )}
      {editingGroup && root && groupData && (
        <RoleGroupForm
          groups={groupData}
          activeId={active?.id ?? root.id}
          group={editingGroup === 'new' ? undefined : editingGroup}
          onClose={() => setEditingGroup(null)}
          onSaved={(group) => {
            setSelected(group.id)
            void groups.mutate((items) => [...(items ?? []).filter(({ id }) => id !== group.id), group])
          }}
        />
      )}
      {editing && root && groupData && (
        <RoleForm
          groups={groupData}
          activeGroupId={active?.id ?? null}
          role={editing === 'new' ? undefined : selectedRole}
          onClose={() => setEditing(null)}
          onSaved={updateList}
        />
      )}
    </WithAdminTab>
  )
}

export default withAdminPage(Roles)
