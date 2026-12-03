import {
  ActionIcon,
  Avatar,
  Badge,
  Box,
  Button,
  Center,
  Group,
  Loader,
  Pagination,
  ScrollArea,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  ThemeIcon,
  Title,
  Tooltip,
} from '@mantine/core'
import { useClipboard, useDebouncedValue } from '@mantine/hooks'
import { useModals } from '@mantine/modals'
import { showNotification } from '@mantine/notifications'
import {
  mdiAccountGroupOutline,
  mdiAccountPlusOutline,
  mdiCheck,
  mdiDeleteOutline,
  mdiLockReset,
  mdiMagnify,
  mdiPencilOutline,
  mdiRefresh,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useEffect, useMemo, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { ActionIconWithConfirm } from '@Components/ActionIconWithConfirm'
import { AdminPage } from '@Components/admin/AdminPage'
import { DepartmentModal } from '@Components/admin/DepartmentModal'
import { ALL_DEPARTMENTS, DepartmentTree, UNASSIGNED_DEPARTMENT } from '@Components/admin/DepartmentTree'
import { OrganizationSelect } from '@Components/admin/OrganizationSelect'
import { UserCreateModal } from '@Components/admin/UserCreateModal'
import { RoleColorMap, UserEditModal } from '@Components/admin/UserEditModal'
import { showErrorMsg } from '@Utils/Shared'
import { useArrayResponse } from '@Hooks/useArrayResponse'
import { useUser } from '@Hooks/useUser'
import api, { DepartmentModel, Role, UserInfoModel } from '@Api'
import controls from '@Styles/OrganizationControls.module.css'
import classes from '@Styles/Users.module.css'

const ITEM_COUNT_PER_PAGE = 30

const Users: FC = () => {
  const [page, setPage] = useState(1)
  const [refreshIndex, setRefreshIndex] = useState(0)
  const [departmentRefreshIndex, setDepartmentRefreshIndex] = useState(0)
  const [departments, setDepartments] = useState<DepartmentModel[]>([])
  const [departmentsLoading, setDepartmentsLoading] = useState(true)
  const [selectedDepartmentId, setSelectedDepartmentId] = useState(ALL_DEPARTMENTS)
  const [activeDepartment, setActiveDepartment] = useState<DepartmentModel | undefined>()
  const [departmentModalOpened, setDepartmentModalOpened] = useState(false)
  const [createModalOpened, setCreateModalOpened] = useState(false)
  const [editModalOpened, setEditModalOpened] = useState(false)
  const [activeUser, setActiveUser] = useState<UserInfoModel>({})
  const { data: users, total, setData: setUsers, updateData: updateUsers } = useArrayResponse<UserInfoModel>()
  const [usersLoading, setUsersLoading] = useState(true)
  const [hint, setHint] = useState('')
  const [debouncedHint] = useDebouncedValue(hint, 300)
  const [status, setStatus] = useState<'all' | 'active' | 'inactive'>('all')
  const [busy, setBusy] = useState(false)

  const modals = useModals()
  const { user: currentUser } = useUser()
  const clipboard = useClipboard()
  const { t } = useTranslation()

  const currentDepartment = departments.find((department) => department.id === selectedDepartmentId)
  const departmentName =
    currentDepartment?.name ??
    (selectedDepartmentId === UNASSIGNED_DEPARTMENT
      ? t('admin.content.departments.unassigned')
      : t('admin.content.departments.all'))
  const departmentMap = useMemo(
    () => new Map(departments.map((department) => [department.id, department])),
    [departments]
  )

  const refreshAll = () => {
    setUsersLoading(true)
    setDepartmentsLoading(true)
    setRefreshIndex((value) => value + 1)
    setDepartmentRefreshIndex((value) => value + 1)
  }

  useEffect(() => {
    let cancelled = false

    api.department
      .departmentTree()
      .then((res) => {
        if (!cancelled) setDepartments(res.data)
      })
      .catch((error) => showErrorMsg(error, t))
      .finally(() => {
        if (!cancelled) setDepartmentsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [departmentRefreshIndex])

  useEffect(() => {
    let cancelled = false

    api.admin
      .adminUsers({
        count: ITEM_COUNT_PER_PAGE,
        skip: (page - 1) * ITEM_COUNT_PER_PAGE,
        keyword: debouncedHint.trim() || undefined,
        departmentId: currentDepartment ? selectedDepartmentId : undefined,
        includeChildren: true,
        unassigned: selectedDepartmentId === UNASSIGNED_DEPARTMENT || undefined,
        active: status === 'all' ? undefined : status === 'active',
      })
      .then((res) => {
        if (cancelled) return
        setUsers(res.data)
        const pageCount = Math.max(1, Math.ceil((res.data.total ?? 0) / ITEM_COUNT_PER_PAGE))
        if (page > pageCount) setPage(pageCount)
      })
      .catch((error) => showErrorMsg(error, t))
      .finally(() => {
        if (!cancelled) setUsersLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [page, refreshIndex, selectedDepartmentId, debouncedHint, status])

  const selectDepartment = (id: string) => {
    if (id === selectedDepartmentId) return
    setUsersLoading(true)
    setSelectedDepartmentId(id)
    setPage(1)
  }

  const changePage = (nextPage: number) => {
    setUsersLoading(true)
    setPage(nextPage)
  }

  const onResetPassword = async (user: UserInfoModel) => {
    setBusy(true)
    try {
      const res = await api.admin.adminResetPassword(user.id!)
      modals.openModal({
        title: t('admin.content.users.reset.title', { name: user.realName || user.userName }),
        children: (
          <Stack>
            <Text>
              <Trans i18nKey="admin.content.users.reset.content" />
            </Text>
            <Text fw="bold" ff="monospace">
              {res.data}
            </Text>
            <Button
              onClick={() => {
                clipboard.copy(res.data)
                showNotification({
                  message: t('admin.notification.users.password_copied'),
                  color: 'teal',
                  icon: <Icon path={mdiCheck} size={1} />,
                })
              }}
            >
              {t('common.button.copy')}
            </Button>
          </Stack>
        ),
      })
    } catch (error) {
      showErrorMsg(error, t)
    } finally {
      setBusy(false)
    }
  }

  const onDelete = async (user: UserInfoModel) => {
    if (!user.id) return
    setBusy(true)
    try {
      await api.admin.adminDeleteUser(user.id)
      showNotification({
        message: t('admin.notification.users.deleted', { name: user.realName || user.userName }),
        color: 'teal',
        icon: <Icon path={mdiCheck} size={1} />,
      })
      refreshAll()
    } catch (error) {
      showErrorMsg(error, t)
    } finally {
      setBusy(false)
    }
  }

  const onDeleteDepartment = (department: DepartmentModel) => {
    modals.openConfirmModal({
      title: t('admin.button.departments.delete'),
      children: <Text size="sm">{t('admin.content.departments.delete_confirm', { name: department.name })}</Text>,
      labels: { confirm: t('common.modal.confirm'), cancel: t('common.modal.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        try {
          await api.department.departmentDelete(department.id)
          showNotification({ color: 'teal', message: t('admin.notification.departments.deleted') })
          if (selectedDepartmentId === department.id) selectDepartment(ALL_DEPARTMENTS)
          refreshAll()
        } catch (error) {
          showErrorMsg(error, t)
        }
      },
    })
  }

  return (
    <AdminPage
      head={<Title order={2}>{t('admin.tab.users')}</Title>}
      headProps={{ h: 'auto', className: classes.pageHeading }}
      isLoading={departmentsLoading && departments.length === 0}
    >
      <Box className={classes.workspace}>
        <DepartmentTree
          departments={departments}
          selectedId={selectedDepartmentId}
          onSelect={selectDepartment}
          onCreate={() => {
            setActiveDepartment(undefined)
            setDepartmentModalOpened(true)
          }}
          onEdit={(department) => {
            setActiveDepartment(department)
            setDepartmentModalOpened(true)
          }}
          onDelete={onDeleteDepartment}
        />

        <Box component="section" aria-labelledby="employee-scope-heading" className={classes.content}>
          <Box component="header" className={classes.scopeHeader}>
            <Group justify="space-between" gap="md" wrap="nowrap">
              <Group gap="sm" className={classes.scopeIdentity} wrap="nowrap">
                <ThemeIcon size={40} variant="transparent" className={classes.scopeIcon}>
                  <Icon path={mdiAccountGroupOutline} size={1.3} />
                </ThemeIcon>
                <Box className={classes.scopeText}>
                  <Title order={3} id="employee-scope-heading">
                    {departmentName}
                  </Title>
                  <Text size="sm" c="dimmed" mt={4}>
                    {currentDepartment
                      ? t('admin.content.departments.summary', {
                          leader: currentDepartment.leaderName || t('admin.content.departments.no_leader'),
                          count: currentDepartment.memberCount ?? 0,
                        })
                      : t('admin.content.departments.filtered_summary', { count: total })}
                  </Text>
                </Box>
              </Group>
              <Button
                className={classes.addEmployee}
                leftSection={<Icon path={mdiAccountPlusOutline} size={0.85} />}
                onClick={() => setCreateModalOpened(true)}
              >
                {t('admin.button.users.add')}
              </Button>
            </Group>
          </Box>

          <Box className={classes.employeeList}>
            <Group className={classes.toolbar} justify="space-between" wrap="nowrap">
              <TextInput
                classNames={{ input: controls.input, section: controls.section }}
                className={classes.employeeSearch}
                maw={440}
                leftSection={<Icon path={mdiMagnify} size={0.85} />}
                rightSection={usersLoading ? <Loader size="xs" /> : undefined}
                placeholder={t('admin.placeholder.users.search')}
                value={hint}
                onChange={(event) => {
                  setUsersLoading(true)
                  setHint(event.currentTarget.value)
                  setPage(1)
                }}
              />
              <Group gap="xs" wrap="nowrap">
                <OrganizationSelect
                  w={140}
                  aria-label={t('admin.content.users.status_all')}
                  value={status}
                  data={[
                    { value: 'all', label: t('admin.content.users.status_all') },
                    { value: 'active', label: t('admin.content.users.status_active') },
                    { value: 'inactive', label: t('admin.content.users.status_inactive') },
                  ]}
                  onChange={(value) => {
                    setUsersLoading(true)
                    setStatus((value ?? 'all') as typeof status)
                    setPage(1)
                  }}
                />
                <Tooltip label={t('common.button.refresh')}>
                  <ActionIcon
                    className={controls.refresh}
                    variant="default"
                    size={40}
                    aria-label={t('common.button.refresh')}
                    onClick={refreshAll}
                  >
                    <Icon path={mdiRefresh} size={0.85} />
                  </ActionIcon>
                </Tooltip>
              </Group>
            </Group>

            <ScrollArea className={classes.tableScroll} scrollbarSize={5} offsetScrollbars="present">
              <Table
                className={classes.employeeTable}
                miw={960}
                verticalSpacing="sm"
                stickyHeader
                withRowBorders={false}
                striped
                highlightOnHover
              >
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t('admin.label.users.employee')}</Table.Th>
                    <Table.Th>{t('account.label.phone')}</Table.Th>
                    <Table.Th>{t('account.label.email')}</Table.Th>
                    <Table.Th>{t('admin.label.users.primary_department')}</Table.Th>
                    <Table.Th>{t('admin.label.users.position')}</Table.Th>
                    <Table.Th>{t('admin.label.users.role')}</Table.Th>
                    <Table.Th>{t('admin.label.users.active')}</Table.Th>
                    <Table.Th ta="right">{t('common.label.actions')}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {users?.map((user) => (
                    <Table.Tr key={user.id}>
                      <Table.Td>
                        <Group className={classes.employeeCell} wrap="nowrap" gap="sm">
                          <Avatar alt="avatar" src={user.avatar} radius="md">
                            {(user.realName || user.userName)?.slice(0, 1) ?? 'U'}
                          </Avatar>
                          <Box style={{ minWidth: 0 }}>
                            <Text size="sm" fw={600} truncate>
                              {user.realName || user.userName}
                            </Text>
                            <Text size="xs" c="dimmed" ff="monospace" truncate>
                              {user.userName}
                            </Text>
                          </Box>
                        </Group>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{user.phone || '—'}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" maw={190} truncate>
                          {user.email}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">
                          {user.primaryDepartmentId
                            ? (departmentMap.get(user.primaryDepartmentId)?.name ?? '—')
                            : t('admin.content.departments.unassigned')}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{user.position || '—'}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Badge size="sm" color={RoleColorMap.get(user.role ?? Role.User)}>
                          {user.role}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        <Switch
                          disabled={busy || user.id === currentUser?.userId || user.isBuiltInAdministrator}
                          checked={user.active ?? false}
                          onChange={async () => {
                            if (!user.id) return
                            setBusy(true)
                            try {
                              await api.admin.adminUpdateUserInfo(user.id, { active: !user.active })
                              if (status === 'all') {
                                updateUsers(
                                  (users ?? []).map((item) =>
                                    item.id === user.id ? { ...item, active: !item.active } : item
                                  )
                                )
                              } else {
                                setUsersLoading(true)
                                setRefreshIndex((value) => value + 1)
                              }
                            } catch (error) {
                              showErrorMsg(error, t)
                            } finally {
                              setBusy(false)
                            }
                          }}
                        />
                      </Table.Td>
                      <Table.Td>
                        <Group wrap="nowrap" gap="xs" justify="flex-end">
                          <Tooltip label={t('admin.button.users.edit')}>
                            <ActionIcon
                              color="blue"
                              onClick={() => {
                                setActiveUser(user)
                                setEditModalOpened(true)
                              }}
                            >
                              <Icon path={mdiPencilOutline} size={0.85} />
                            </ActionIcon>
                          </Tooltip>
                          <ActionIconWithConfirm
                            iconPath={mdiLockReset}
                            color="orange"
                            message={t('admin.content.users.reset.message', { name: user.realName || user.userName })}
                            disabled={busy}
                            onClick={() => onResetPassword(user)}
                          />
                          <ActionIconWithConfirm
                            iconPath={mdiDeleteOutline}
                            color="alert"
                            message={t('admin.content.users.delete', { name: user.realName || user.userName })}
                            disabled={busy || user.id === currentUser?.userId || user.isBuiltInAdministrator}
                            onClick={() => onDelete(user)}
                          />
                        </Group>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                  {users?.length === 0 && (
                    <Table.Tr>
                      <Table.Td colSpan={8} className={classes.emptyCell}>
                        <Center h="100%">
                          <Stack align="center" gap="xs">
                            <ThemeIcon size={46} radius="xl" variant="light" color="gray">
                              <Icon path={mdiAccountGroupOutline} size={1.1} />
                            </ThemeIcon>
                            <Text c="dimmed" size="sm">
                              {t('admin.content.users.empty')}
                            </Text>
                          </Stack>
                        </Center>
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Table.Tbody>
              </Table>
            </ScrollArea>

            <Group justify="space-between" px="md" py="sm">
              <Text fw={500} size="sm" c="dimmed">
                <Trans
                  i18nKey="admin.content.users.stats"
                  values={{ total }}
                  components={{ count: <strong className={classes.totalCount} /> }}
                />
              </Text>
              {total > ITEM_COUNT_PER_PAGE && (
                <Pagination
                  size="sm"
                  value={page}
                  total={Math.ceil(total / ITEM_COUNT_PER_PAGE)}
                  onChange={changePage}
                />
              )}
            </Group>
          </Box>
        </Box>
      </Box>

      <DepartmentModal
        opened={departmentModalOpened}
        department={activeDepartment}
        departments={departments}
        onClose={() => setDepartmentModalOpened(false)}
        onSaved={refreshAll}
      />
      <UserCreateModal
        opened={createModalOpened}
        departments={departments}
        defaultDepartmentId={currentDepartment?.id}
        onClose={() => setCreateModalOpened(false)}
        onCreated={refreshAll}
      />
      <UserEditModal
        title={t('admin.button.users.edit')}
        user={activeUser}
        departments={departments}
        opened={editModalOpened}
        onClose={() => setEditModalOpened(false)}
        onSaved={refreshAll}
      />
    </AdminPage>
  )
}

export default Users
