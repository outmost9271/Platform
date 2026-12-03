import { Alert, Button, Group, Loader, ScrollArea, Stack, Switch, Text } from '@mantine/core'
import { FC, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import api, { RoleAssignmentTarget } from '@Api'

interface RoleAssignmentModalProps {
  target: RoleAssignmentTarget
  id: string
  name: string
  onClose: () => void
}

const options = { refreshInterval: 0, shouldRetryOnError: false, keepPreviousData: false }

export const RoleAssignmentModal: FC<RoleAssignmentModalProps> = ({ target, id, name, onClose }) => {
  const { t } = useTranslation()
  const roles = api.admin.useAdminRoles(options)
  const grants = api.admin.useAdminRoleAssignment(target, id, options)
  const assignment = grants.data
  const writing = useRef(false)
  const [pending, setPending] = useState<string>()
  const [updateFailed, setUpdateFailed] = useState(false)

  const toggle = async (roleId: string, checked: boolean) => {
    if (writing.current || !assignment) return
    writing.current = true
    setPending(roleId)
    setUpdateFailed(false)
    try {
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
      setPending(undefined)
    }
  }

  const close = () => {
    if (!writing.current) onClose()
  }

  return (
    <DraggableModal
      opened
      onClose={close}
      busy={pending !== undefined}
      size="lg"
      title={t('admin.roleAssignment.title')}
    >
      <Stack>
        <Text size="sm" c="dimmed">
          {t(
            target === 'departments'
              ? 'admin.roleAssignment.department_description'
              : 'admin.roleAssignment.description',
            { name }
          )}
        </Text>
        {roles.error || grants.error ? (
          <Alert color="red" role="alert">
            <Group justify="space-between">
              <Text size="sm">{t('admin.roleAssignment.fetch_failed')}</Text>
              <Button
                variant="default"
                size="xs"
                loading={roles.isValidating || grants.isValidating}
                onClick={() => void Promise.allSettled([roles.mutate(), grants.mutate()])}
              >
                {t('common.button.retry')}
              </Button>
            </Group>
          </Alert>
        ) : !roles.data || !assignment ? (
          <Loader size="sm" />
        ) : roles.data.length === 0 ? (
          <Text size="sm" c="dimmed" py="sm">
            {t('admin.roleAssignment.empty')}
          </Text>
        ) : (
          <ScrollArea.Autosize mah="min(340px, 44dvh)" scrollbarSize={5} offsetScrollbars="present">
            <Stack gap="sm" p="xs" aria-busy={pending !== undefined || undefined}>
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
        {updateFailed && (
          <Alert color="red" role="alert">
            {t('admin.roleAssignment.update_failed')}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={close}>
            {t('admin.roleAssignment.close')}
          </Button>
        </Group>
      </Stack>
    </DraggableModal>
  )
}
