import {
  Avatar,
  Badge,
  Box,
  Button,
  Group,
  Loader,
  ScrollArea,
  Stack,
  Switch,
  Table,
  Text,
  ThemeIcon,
  Title,
  getDefaultZIndex,
} from '@mantine/core'
import { useClipboard } from '@mantine/hooks'
import { useModals } from '@mantine/modals'
import { showNotification } from '@mantine/notifications'
import {
  mdiAccountGroupOutline,
  mdiPlus,
  mdiCheck,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { BusinessTable, RecordDialog, TableTrigger } from '@Shared/ui/BusinessTable'
import { ConfirmRowAction, useActionConfirmation } from '@Shared/ui/ConfirmRowAction'
import { RowAction } from '@Shared/ui/RowAction'
import { ListFooter } from '@Shared/ui/ListFooter'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { withAdminPage } from '../components/AdminPage'
import { ATrustBindingsModal } from '../components/ATrustBindingsModal'
import { WithAdminTab } from '../components/WithAdminTab'
import { useAdminEditor } from '../hooks/useAdminEditor'
import { adminAccessDenied, useAdminReadOptions } from '../hooks/useAdminReadOptions'
import { DepartmentModal } from '../components/DepartmentModal'
import { ALL_DEPARTMENTS, DepartmentTree, UNASSIGNED_DEPARTMENT } from '../components/DepartmentTree'
import { AppSelect } from '@Shared/ui/AppSelect'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { SearchInput } from '@Shared/ui/SearchInput'
import { UserCreateModal } from '../components/UserCreateModal'
import { RoleColorMap, UserEditModal } from '../components/UserEditModal'
import { showErrorMsg, tryGetErrorMsg } from '@Shared/api/clientErrors'
import { useExitSnapshot } from '@Shared/hooks/useExitSnapshot'
import { usePagedSearch } from '@Shared/hooks/usePagedSearch'
import { useUser } from '@App/session/useUser'
import api, { DepartmentModel, Role, UserInfoModel } from '@Api'
import adminTable from '../AdminListTable.module.css'
import classes from '../Users.module.css'

const ITEM_COUNT_PER_PAGE = 30
const emptyDepartments: DepartmentModel[] = []

const Users: FC = () => {
  const [page, setPage] = useState(1)
  const [selectedDepartmentId, setSelectedDepartmentId] = useState(ALL_DEPARTMENTS)
  const departmentEditor = useAdminEditor<DepartmentModel | undefined>()
  const creator = useAdminEditor<void>()
  const userEditor = useAdminEditor<UserInfoModel>()
  const [selectedUserId, setSelectedUserId] = useState<string>()
  const [bindingsUserId, setBindingsUserId] = useState<string>()
  const { modals } = useModals()
  const [resetResult, setResetResult] = useState<{ name: string; password: string }>()
  const resetName = useExitSnapshot(!!resetResult, resetResult?.name)
  const search = usePagedSearch('', setPage)
  // Typing alone keeps the last committed page. A new scope must not query page one with the old word.
  const [scopeChangedWhileTyping, setScopeChangedWhileTyping] = useState(false)
  const waitingForScope = search.pending && scopeChangedWhileTyping
  const [refreshing, setRefreshing] = useState(false)
  const [status, setStatus] = useState<'all' | 'active' | 'inactive'>('all')
  const pendingUserIds = useRef(new Set<string>())
  const [pendingUsers, setPendingUsers] = useState<ReadonlySet<string>>(() => new Set())

  const confirmAction = useActionConfirmation()
  const { user: currentUser, error: authError } = useUser()
  const clipboard = useClipboard()
  const { t } = useTranslation()
  const canFetch = !authError && currentUser?.role === Role.Admin
  const listOptions = useAdminReadOptions(() => {
    setSelectedUserId(undefined)
    setResetResult(undefined)
    creator.discard()
    userEditor.discard()
    departmentEditor.discard()
  })
  const {
    data: tree,
    error: treeError,
    isValidating: treeValidating,
    mutate: reloadDepartments,
  } = api.department.useDepartmentTree(listOptions, canFetch)
  const {
    data: response,
    error: usersError,
    isValidating: usersValidating,
    mutate: reloadUsers,
  } = api.admin.useAdminUsers(
    {
      count: ITEM_COUNT_PER_PAGE,
      skip: (page - 1) * ITEM_COUNT_PER_PAGE,
      keyword: search.query || undefined,
      departmentId:
        selectedDepartmentId === ALL_DEPARTMENTS || selectedDepartmentId === UNASSIGNED_DEPARTMENT
          ? undefined
          : selectedDepartmentId,
      includeChildren: true,
      unassigned: selectedDepartmentId === UNASSIGNED_DEPARTMENT || undefined,
      active: status === 'all' ? undefined : status === 'active',
    },
    {
      ...listOptions,
      // After deletion, an earlier page must refresh its items and total instead of reusing a recent request.
      dedupingInterval: 0,
      // SWR only calls onSuccess for a fresh response to the current key, not a cached page on revisit.
      onSuccess: (fresh) => {
        if (fresh.total == null) return
        const lastPage = Math.max(1, Math.ceil(fresh.total / ITEM_COUNT_PER_PAGE))
        if (page <= lastPage) return
        // If the draft is reverted, the confirmed correction still applies, without an intermediate read.
        if (search.pending) setScopeChangedWhileTyping(true)
        setPage((current) => current === page ? lastPage : current)
      },
    },
    canFetch && !waitingForScope
  )
  const denied = adminAccessDenied(treeError) || adminAccessDenied(usersError)
  const departments = !denied && tree ? tree : emptyDepartments
  const outOfRange = page > 1 && response?.total != null && response.total <= (page - 1) * ITEM_COUNT_PER_PAGE
  const usersResponse = canFetch && !denied && !waitingForScope && !outOfRange ? response : undefined
  const total = usersResponse?.total
  const usersPending = canFetch && !usersResponse && !usersError && !denied
  // Provider confirmations may outlive their row, range or even this page.
  const visibleUsers = useRef<UserInfoModel[]>([])
  useLayoutEffect(() => {
    visibleUsers.current = search.pending ? [] : usersResponse?.data ?? []
    return () => { visibleUsers.current = [] }
  }, [usersResponse, search.pending])

  const currentDepartment = departments.find((department) => department.id === selectedDepartmentId)
  const leaderName = currentDepartment?.leaderName?.trim()
  const leaderUserName = currentDepartment?.leaderUserName?.trim()
  const leaderLabel =
    leaderName && leaderUserName && leaderName !== leaderUserName
      ? `${leaderName} (${leaderUserName})`
      : leaderName || leaderUserName
  const departmentName = selectedDepartmentId === ALL_DEPARTMENTS
    ? t('admin.content.departments.all')
    : selectedDepartmentId === UNASSIGNED_DEPARTMENT
      ? t('admin.content.departments.unassigned')
      : currentDepartment?.name ?? '—'
  const departmentMap = useMemo(
    () => new Map(departments.map((department) => [department.id, department])),
    [departments]
  )

  const users = usersResponse?.data.map((user) => {
    const account = user.userName?.trim() || user.email?.trim() || user.id
    const name = user.realName?.trim() || account || '—'
    const suffix = account && account !== name ? t('admin.content.users.account_suffix', { account }) : ''
    const department = user.primaryDepartmentId
      ? (departmentMap.get(user.primaryDepartmentId)?.name ?? '—')
      : t('admin.content.departments.unassigned')
    return { user, name, suffix, identity: name + suffix, department }
  })
  const selected = selectedUserId && !search.pending ? users?.find(({ user }) => user.id === selectedUserId) : undefined
  if (selectedUserId && !selected) setSelectedUserId(undefined)
  const protectedUser = selected?.user.id === currentUser?.userId || selected?.user.isBuiltInAdministrator
  const profile = currentUser as (typeof currentUser & { canManageATrustBindings?: boolean }) | undefined
  const bindingTarget = canFetch && profile?.canManageATrustBindings === true && !protectedUser && selected?.user.role === Role.User
    ? selected.user.id : undefined
  if (bindingsUserId && bindingsUserId !== bindingTarget) setBindingsUserId(undefined)

  const refreshAll = () => Promise.allSettled([reloadUsers(), reloadDepartments()])
  const refreshManually = async () => {
    if (search.pending || refreshing) return
    setRefreshing(true)
    await refreshAll()
    setRefreshing(false)
  }

  const selectDepartment = (id: string) => {
    if (id === selectedDepartmentId) return
    setSelectedDepartmentId(id)
    setScopeChangedWhileTyping(search.pending)
    setPage(1)
  }

  const runUserAction = async (user: UserInfoModel, action: (id: string) => Promise<void>) => {
    const id = user.id
    if (!id || !visibleUsers.current.includes(user) || pendingUserIds.current.has(id)) return
    pendingUserIds.current.add(id)
    setPendingUsers(new Set(pendingUserIds.current))
    try {
      await action(id)
    } catch (error) {
      showErrorMsg(error, t)
    } finally {
      pendingUserIds.current.delete(id)
      setPendingUsers(new Set(pendingUserIds.current))
    }
  }

  const onToggleActivation = (user: UserInfoModel) =>
    runUserAction(user, async (id) => {
      const active = !user.active
      await api.admin.adminUpdateUserInfo(id, { active })
      await reloadUsers(
        (response) =>
          response && {
            ...response,
            data: response.data.map((item) => (item.id === id ? { ...item, active } : item)),
          }
      ).catch(() => {})
    })

  const onResetPassword = (user: UserInfoModel, name: string) =>
    runUserAction(user, async (id) => {
      const res = await api.admin.adminResetPassword(id)
      setResetResult({ name, password: res.data })
    })

  const onDelete = (user: UserInfoModel, name: string) =>
    runUserAction(user, async (id) => {
      await api.admin.adminDeleteUser(id)
      setSelectedUserId(undefined)
      showNotification({
        message: t('admin.notification.users.deleted', { name }),
        color: 'teal',
        icon: <Icon path={mdiCheck} size={1} />,
      })
      await refreshAll()
    })

  const onDeleteDepartment = (department: DepartmentModel) => {
    confirmAction({
      action: 'delete',
      title: t('admin.button.departments.delete'),
      message: t('admin.content.departments.delete_confirm', { name: department.name }),
      onConfirm: async () => {
        try {
          await api.department.departmentDelete(department.id)
          showNotification({ color: 'teal', message: t('admin.notification.departments.deleted') })
          if (selectedDepartmentId === department.id) selectDepartment(ALL_DEPARTMENTS)
          void refreshAll()
        } catch (error) {
          showErrorMsg(error, t)
        }
      },
    })
  }

  return (
    <WithAdminTab>
      <Box className={classes.workspace}>
        <DepartmentTree
          departments={departments}
          isLoading={!tree && !treeError && !denied}
          failed={!!treeError || denied}
          sharedPending={usersPending}
          selectedId={selectedDepartmentId}
          onSelect={selectDepartment}
          onCreate={() => departmentEditor.open(undefined)}
          onEdit={departmentEditor.open}
          onDelete={onDeleteDepartment}
        />

        <Box component="section" aria-labelledby="employee-scope-heading" className={classes.content}>
          <Box component="header" className={classes.scopeHeader}>
            <ThemeIcon size={40} variant="transparent">
              <Icon path={mdiAccountGroupOutline} size={1.3} />
            </ThemeIcon>
            <Title order={3} id="employee-scope-heading" title={departmentName}>
              {departmentName}
            </Title>
            {leaderLabel && (
              <Text className={classes.scopeLeader} size="sm" c="dimmed" title={leaderLabel}>
                {leaderLabel}
              </Text>
            )}
            <Button
              h="var(--app-toolbar-field-size)"
              leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}
              disabled={denied}
              onClick={() => creator.open()}
            >
              {t('admin.button.users.add')}
            </Button>
          </Box>

          <Box className={classes.employeeList}>
            <WorkspaceToolbar className={classes.toolbar} justify="space-between" wrap="nowrap">
              <SearchInput
                className={classes.employeeSearch}
                maw={440}
                placeholder={t('admin.placeholder.users.search')}
                value={search.input}
                onChange={(event) => {
                  if (!search.pending) setScopeChangedWhileTyping(false)
                  search.setInput(event.currentTarget.value)
                }}
              />
              <Group gap="xs" wrap="nowrap">
                <AppSelect
                  appearance="toolbar"
                  filterActive={status !== 'all'}
                  w={140}
                  aria-label={t('admin.content.users.status_all')}
                  value={status}
                  data={[
                    { value: 'all', label: t('admin.content.users.status_all') },
                    { value: 'active', label: t('admin.content.users.status_active') },
                    { value: 'inactive', label: t('admin.content.users.status_inactive') },
                  ]}
                  onChange={(value) => {
                    setStatus((value ?? 'all') as typeof status)
                    setScopeChangedWhileTyping(search.pending)
                    setPage(1)
                  }}
                />
                <RefreshButton label={t('common.button.refresh')} loading={refreshing} disabled={search.pending}
                  onClick={() => void refreshManually()} />
              </Group>
            </WorkspaceToolbar>

            <ScrollArea className={classes.tableScroll} scrollbarSize={5} offsetScrollbars="present"
              classNames={{ content: adminTable.tableContent, viewport: adminTable.tableViewport }}>
              <BusinessTable variant="clickable" layout="fixed" miw={860} stickyHeader>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th scope="col" w={196}>{t('admin.label.users.employee')}</Table.Th>
                    <Table.Th scope="col" w={132}>{t('account.label.phone')}</Table.Th>
                    <Table.Th scope="col">{t('account.label.email')}</Table.Th>
                    <Table.Th scope="col" w="13%">{t('admin.label.users.primary_department')}</Table.Th>
                    <Table.Th scope="col" w="11%">{t('admin.label.users.position')}</Table.Th>
                    <Table.Th scope="col" w={104}>{t('admin.label.users.role')}</Table.Th>
                    <Table.Th scope="col" w={96}>{t('admin.label.users.active')}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody inert={search.pending || undefined} aria-busy={search.pending || undefined}>
                  {(usersError || treeError) && (
                    <Table.Tr>
                      <Table.Td colSpan={7}>
                        <RetryNotice appearance="quiet" loading={usersValidating || treeValidating}
                          onRetry={refreshAll} retryLabel={t('common.button.retry')}>
                          {tryGetErrorMsg(usersError ?? treeError, t)}
                        </RetryNotice>
                      </Table.Td>
                    </Table.Tr>
                  )}
                  {users?.map(({ user, name, suffix, identity, department }) => (
                    <Table.Tr key={user.id} aria-busy={pendingUsers.has(user.id ?? '') || undefined}>
                      <Table.Td>
                        <Group wrap="nowrap" gap="xs">
                          <Avatar aria-hidden="true" src={user.avatar} radius="xl" size={32}>
                            {name.slice(0, 1)}
                          </Avatar>
                          <TableTrigger aria-label={identity} title={identity} style={{ minWidth: 0 }}
                            disabled={!user.id} onClick={() => setSelectedUserId(user.id ?? undefined)}>
                            <Text span display="block" inherit truncate>{name}</Text>
                            {suffix && <Text span display="block" size="xs" c="dimmed" fw={400} ff="monospace" truncate>{suffix}</Text>}
                          </TableTrigger>
                        </Group>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" c="dimmed" truncate title={user.phone ?? undefined}>{user.phone || '—'}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" c="dimmed" truncate title={user.email ?? undefined}>{user.email || '—'}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" c={user.primaryDepartmentId ? undefined : 'dimmed'} truncate title={department}>
                          {department}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" c="dimmed" truncate title={user.position ?? undefined}>{user.position || '—'}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Badge display="grid" variant="light" tt="none"
                          color={RoleColorMap.get(user.role ?? Role.User)} c="var(--mantine-color-text)">
                          {user.role}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" c={user.active ? undefined : 'dimmed'}>
                          {t(user.active ? 'admin.content.users.status_active' : 'admin.content.users.status_inactive')}
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                  {usersPending && (
                    <Table.Tr>
                      <Table.Td colSpan={7} ta="center" py="lg">
                        <PendingRegion key={search.query} minHeight={24}>{!search.pending && <Loader size="sm" />}</PendingRegion>
                      </Table.Td>
                    </Table.Tr>
                  )}
                  {users?.length === 0 && total === 0 && (
                    <Table.Tr>
                      <Table.Td colSpan={7} py={0}>
                        <Empty appearance="panel" mdiPath={mdiAccountGroupOutline} description={t('admin.content.users.empty')} />
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Table.Tbody>
              </BusinessTable>
            </ScrollArea>

            <div inert={search.pending || undefined}>
              <ListFooter appearance="compact" pending={!usersResponse} total={total ?? 0} page={page}
                pageSize={ITEM_COUNT_PER_PAGE} onPageChange={(next) => { if (!search.pending) setPage(next) }} px="md" py="sm">
                {total != null && (
                  <Trans
                    i18nKey="admin.content.users.stats"
                    values={{ total }}
                    components={{ count: <strong className={classes.totalCount} /> }}
                  />
                )}
              </ListFooter>
            </div>
          </Box>
        </Box>
      </Box>

      {selected && (
        <RecordDialog
          title={selected.identity}
          onClose={() => setSelectedUserId(undefined)}
          replaced={!!bindingsUserId}
          paused={!!userEditor.modal?.props.opened || !!resetResult || modals.length > 0}
          busy={pendingUsers.has(selected.user.id ?? '')}
          fields={[
            { label: t('account.label.phone'), value: selected.user.phone || '—' },
            { label: t('account.label.email'), value: selected.user.email || '—' },
            { label: t('admin.label.users.primary_department'), value: selected.department },
            { label: t('admin.label.users.position'), value: selected.user.position || '—' },
            { label: t('admin.label.users.role'), value: selected.user.role || '—' },
            { label: t('admin.label.users.active'), value: (
              <Switch aria-label={t('admin.label.users.active')} disabled={protectedUser}
                checked={selected.user.active ?? false} onChange={() => void onToggleActivation(selected.user)} />
            ) },
          ]}
          actions={<>
            <RowAction action="edit" label={t('admin.button.users.edit')} onClick={() => userEditor.open(selected.user)} />
            <ConfirmRowAction action="reset"
              label={t('admin.content.users.reset.title', { name: selected.identity })}
              message={t('admin.content.users.reset.message', { name: selected.identity })}
              onConfirm={() => onResetPassword(selected.user, selected.identity)} />
            <ConfirmRowAction action="delete" label={t('common.modal.delete')} disabled={protectedUser}
              message={t('admin.content.users.delete', { name: selected.identity })}
              onConfirm={() => onDelete(selected.user, selected.identity)} />
            {bindingTarget && (
              <Button variant="default" aria-haspopup="dialog" data-autofocus onClick={() => setBindingsUserId(bindingTarget)}>
                {t('admin.atrust.title')}
              </Button>
            )}
          </>}
        />
      )}
      {selected && bindingsUserId && bindingsUserId === bindingTarget && (
        <ATrustBindingsModal key={bindingsUserId} userId={bindingsUserId} name={selected.identity}
          onClose={() => setBindingsUserId(undefined)} />
      )}
      <DraggableModal
        appearance="compact"
        zIndex={getDefaultZIndex('modal') + 1}
        opened={!!resetResult}
        onClose={() => setResetResult(undefined)}
        onExitTransitionEnd={resetName.onExitTransitionEnd}
        title={t('admin.content.users.reset.title', { name: resetName.display })}
      >
        {resetName.display && (
          <Stack>
            <Text>
              <Trans i18nKey="admin.content.users.reset.content" />
            </Text>
            <Text fw="bold" ff="monospace">
              {resetResult?.password ?? '\u00a0'}
            </Text>
            <Group justify="flex-end">
              <Button
                onClick={() => {
                  if (!resetResult) return
                  clipboard.copy(resetResult.password)
                  showNotification({
                    message: t('admin.notification.users.password_copied'),
                    color: 'teal',
                    icon: <Icon path={mdiCheck} size={1} />,
                  })
                }}
              >
                {t('common.button.copy')}
              </Button>
            </Group>
          </Stack>
        )}
      </DraggableModal>
      {departmentEditor.modal && (
        <DepartmentModal key={departmentEditor.modal.id} {...departmentEditor.modal.props}
          department={departmentEditor.modal.value} departments={departments}
          defaultParentId={currentDepartment?.id} onSaved={refreshAll} />
      )}
      {creator.modal && (
        <UserCreateModal key={creator.modal.id} {...creator.modal.props} departments={departments}
          defaultDepartmentId={currentDepartment?.id} onCreated={refreshAll} />
      )}
      {userEditor.modal && (
        <UserEditModal key={userEditor.modal.id} {...userEditor.modal.props} title={t('admin.button.users.edit')}
          user={userEditor.modal.value} departments={departments} onSaved={refreshAll} />
      )}
    </WithAdminTab>
  )
}

export default withAdminPage(Users)
