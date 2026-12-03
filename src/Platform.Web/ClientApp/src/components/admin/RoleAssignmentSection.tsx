import { Alert, Button, Group, Loader, ScrollArea, Stack, Switch, Text } from '@mantine/core'
import { FC, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { namedTreePaths } from '@Utils/Organization'
import api, { RoleAssignmentTarget } from '@Api'

interface RoleAssignmentSectionProps {
  target: RoleAssignmentTarget
  id: string
  name: string
  onBusyChange: (busy: boolean) => void
}

const options = { refreshInterval: 0, shouldRetryOnError: false, keepPreviousData: false }

export const RoleAssignmentSection: FC<RoleAssignmentSectionProps> = ({ target, id, name, onBusyChange }) => {
  const { t } = useTranslation()
  const heading = useId()
  const roles = api.admin.useAdminRoles(options)
  const grants = api.admin.useAdminRoleAssignment(target, id, options)
  const groups = api.admin.useAdminRoleGroups(options, target === 'users')
  const groupPaths = namedTreePaths(groups.data ?? [])
  const assignment = grants.data
  const writing = useRef(false)
  const [updateFailed, setUpdateFailed] = useState(false)

  const toggle = async (roleId: string, checked: boolean, isGroup = false) => {
    if (writing.current || !assignment) return
    writing.current = true
    onBusyChange(true)
    setUpdateFailed(false)
    try {
      if (isGroup) {
        await api.admin.adminSetUserRoleGroup(id, roleId, checked)
        await grants.mutate()
        return
      }
      await grants.mutate(
        async (current = assignment) => {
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
      writing.current = false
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
      {roles.error || grants.error || groups.error ? (
        <Alert color="red" role="alert">
          <Group justify="space-between">
            <Text size="sm">{t('admin.roleAssignment.fetch_failed')}</Text>
            <Button
              type="button"
              variant="default"
              size="xs"
              loading={roles.isValidating || grants.isValidating || groups.isValidating}
              onClick={() => void Promise.allSettled([roles.mutate(), grants.mutate(), groups.mutate()])}
            >
              {t('common.button.retry')}
            </Button>
          </Group>
        </Alert>
      ) : !roles.data || !assignment ? (
        <Loader size="sm" />
      ) : roles.data.length === 0 ? (
        <Text size="sm" c="dimmed">
          {t('admin.roleAssignment.empty')}
        </Text>
      ) : (
        <ScrollArea.Autosize mah="min(220px, 28dvh)" scrollbarSize={5} offsetScrollbars="present">
          <Stack gap="sm" p={2}>
            {roles.data.map((role) => (
              <Switch
                key={role.id}
                label={
                  <Text size="sm" fw={500} style={{ overflowWrap: 'anywhere' }}>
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
      {target === 'users' && assignment && !grants.error && !groups.error && groupPaths.length > 0 && (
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
