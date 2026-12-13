import { Alert, Loader, ScrollArea, Stack, Switch, Text } from '@mantine/core'
import { FC, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { firstLineSwitchStyles } from '@Components/admin/SwitchLabel'
import { adminAccessDenied, useAdminReadOptions } from '@Components/admin/useAdminReadOptions'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { useExitSnapshot } from '@Hooks/useExitSnapshot'
import { namedTreePaths } from '@Utils/Organization'
import api, { RoleAssignmentTarget } from '@Api'

interface RoleAssignmentSectionProps {
  target: RoleAssignmentTarget
  id: string
  name: string
  opened: boolean
  onBusyChange: (busy: boolean) => boolean
}

export const RoleAssignmentSection: FC<RoleAssignmentSectionProps> = ({ target, id, name, opened, onBusyChange }) => {
  const { t } = useTranslation()
  const heading = useId()
  const options = { ...useAdminReadOptions(), isPaused: () => !opened }
  const roles = api.admin.useAdminRoles(options)
  const grants = api.admin.useAdminRoleAssignment(target, id, options)
  const groups = api.admin.useAdminRoleGroups(options, target === 'users')
  const error = roles.error || grants.error || groups.error
  const groupsBlocked = !!grants.error || !!groups.error || adminAccessDenied(roles.error)
  // The editor is disposed on exit. Freeze only its read-only presentation, never the source of a write.
  const { display } = useExitSnapshot(opened, {
    roles: roles.data,
    assignment: grants.data,
    groups: groups.data,
    failed: !!error,
    groupsBlocked,
  })
  const { assignment } = display
  const groupPaths = namedTreePaths(display.groups ?? [])
  const loadingRoles = !display.roles || !assignment
  const [updateFailed, setUpdateFailed] = useState(false)

  const toggle = async (roleId: string, checked: boolean, isGroup = false) => {
    const currentAssignment = grants.data
    if (!opened || !currentAssignment || (isGroup ? groupsBlocked : error) || !onBusyChange(true)) return
    setUpdateFailed(false)
    try {
      if (isGroup) {
        await api.admin.adminSetUserRoleGroup(id, roleId, checked)
        await grants.mutate()
        return
      }
      await grants.mutate(
        async (current = currentAssignment) => {
          await api.admin.adminSetRoleAssignment(target, id, roleId, checked)
          const direct = checked
            ? [...new Set([...current.direct, roleId])]
            : current.direct.filter((value) => value !== roleId)
          return { ...current, direct }
        },
        { revalidate: true }
      )
    } catch {
      setUpdateFailed(true)
    } finally {
      onBusyChange(false)
    }
  }

  return (
    <Stack
      component="section"
      aria-labelledby={heading}
      bg="var(--mantine-color-default-hover)"
      p="sm"
      bdrs="md"
      gap="xs"
    >
      <Text id={heading} size="sm" fw={600}>
        {t('admin.roleAssignment.title')}
      </Text>
      <Text size="xs" c="dimmed">
        {t(
          target === 'departments' ? 'admin.roleAssignment.department_description' : 'admin.roleAssignment.description',
          { name }
        )}{' '}
        {t('admin.roleAssignment.auto_save')}
      </Text>
      {display.failed ? (
        <RetryNotice loading={roles.isValidating || grants.isValidating || groups.isValidating}
          onRetry={() => void Promise.allSettled([roles.mutate(), grants.mutate(), groups.mutate()])}
          retryLabel={t('common.button.retry')}>
          {t('admin.roleAssignment.fetch_failed')}
        </RetryNotice>
      ) : !display.roles || !assignment ? (
        <PendingRegion minHeight="min(160px, 28dvh)">{opened && <Loader size="sm" />}</PendingRegion>
      ) : display.roles.length === 0 ? (
        <Text size="sm" c="dimmed">
          {t('admin.roleAssignment.empty')}
        </Text>
      ) : (
        <ScrollArea.Autosize mah="min(220px, 28dvh)" scrollbarSize={5} offsetScrollbars="present">
          <Stack gap="sm" p={2}>
            {display.roles.map((role) => (
              <Switch
                key={role.id}
                styles={firstLineSwitchStyles}
                label={
                  <Text component="span" display="block" size="sm" fw={500} lh="inherit">
                    {role.name}
                  </Text>
                }
                checked={assignment.direct.includes(role.id)}
                description={assignment.inherited.includes(role.id) ? t('admin.roleAssignment.inherited') : undefined}
                onChange={(event) => void toggle(role.id, event.currentTarget.checked)}
              />
            ))}
          </Stack>
        </ScrollArea.Autosize>
      )}
      {target === 'users' && !display.groupsBlocked && (!display.groups || !assignment) && (
        <PendingRegion minHeight="min(175px, 25dvh)">{opened && !loadingRoles && <Loader size="sm" />}</PendingRegion>
      )}
      {target === 'users' && assignment && !display.groupsBlocked && groupPaths.length > 0 && (
        <Stack gap="xs" mt="xs">
          <Text size="sm" fw={600}>
            {t('admin.roleGroups.assigned')}
          </Text>
          <Text size="xs" c="dimmed">
            {t('admin.roleGroups.assignment_hint')}
          </Text>
          <ScrollArea.Autosize mah="min(175px, 25dvh)" scrollbarSize={5} offsetScrollbars="present">
            <Stack gap="sm" p={2}>
              {groupPaths.map(({ id: groupId, label }) => (
                <Switch
                  key={groupId}
                  styles={firstLineSwitchStyles}
                  label={label}
                  checked={assignment.groups?.includes(groupId) ?? false}
                  onChange={(event) => void toggle(groupId, event.currentTarget.checked, true)}
                />
              ))}
            </Stack>
          </ScrollArea.Autosize>
        </Stack>
      )}
      {updateFailed && (
        <Alert color="red" role="alert">
          {t('admin.roleAssignment.update_failed')}
        </Alert>
      )}
    </Stack>
  )
}
