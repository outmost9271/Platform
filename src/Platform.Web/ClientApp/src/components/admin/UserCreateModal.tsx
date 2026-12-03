import { Button, Grid, Group, PasswordInput, Radio, SimpleGrid, Stack, Switch, Text, TextInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { StrengthPasswordInput } from '@Components/StrengthPasswordInput'
import { OrganizationSelect } from '@Components/admin/OrganizationSelect'
import { RoleColorMap } from '@Components/admin/UserEditModal'
import { showErrorMsg } from '@Utils/Shared'
import { useSyncOnChange } from '@Hooks/useSyncOnChange'
import api, { DepartmentModel, Role, UserCreateModel } from '@Api'

interface UserCreateModalProps {
  opened: boolean
  departments: DepartmentModel[]
  defaultDepartmentId?: string | null
  onClose: () => void
  onCreated: () => Promise<void> | void
}

export const UserCreateModal: FC<UserCreateModalProps> = ({
  opened,
  departments,
  defaultDepartmentId,
  onClose,
  onCreated,
}) => {
  const initialModel = (): UserCreateModel => ({
    userName: '',
    email: '',
    password: '',
    realName: '',
    phone: null,
    position: '',
    primaryDepartmentId: defaultDepartmentId ?? null,
    role: Role.User,
    active: true,
  })
  const [model, setModel] = useState<UserCreateModel>(initialModel)
  const [retypedPassword, setRetypedPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const { t } = useTranslation()

  useSyncOnChange([opened, defaultDepartmentId], () => {
    if (!opened) return
    setModel(initialModel())
    setRetypedPassword('')
  })

  const save = async () => {
    if (busy || !opened || model.password !== retypedPassword) return
    setBusy(true)
    try {
      await api.admin.adminAddUsers([{ ...model, phone: model.phone?.trim() || null }])
      showNotification({ color: 'teal', message: t('admin.notification.users.created') })
      await onCreated()
      onClose()
    } catch (error) {
      showErrorMsg(error, t)
    } finally {
      setBusy(false)
    }
  }

  return (
    <DraggableModal opened={opened} onClose={onClose} busy={busy} size="xl" title={t('admin.button.users.add')}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Stack gap="md">
          <SimpleGrid cols={2}>
            <TextInput
              required
              maxLength={128}
              label={t('account.label.real_name')}
              value={model.realName ?? ''}
              onChange={(event) => setModel({ ...model, realName: event.currentTarget.value })}
            />
            <TextInput
              required
              minLength={3}
              maxLength={15}
              label={t('account.label.username')}
              value={model.userName}
              onChange={(event) => setModel({ ...model, userName: event.currentTarget.value })}
            />
            <TextInput
              required
              type="email"
              label={t('account.label.email')}
              value={model.email}
              onChange={(event) => setModel({ ...model, email: event.currentTarget.value })}
            />
            <TextInput
              type="tel"
              label={t('account.label.phone')}
              value={model.phone ?? ''}
              onChange={(event) => setModel({ ...model, phone: event.currentTarget.value })}
            />
            <OrganizationSelect
              formField
              searchable
              clearable
              label={t('admin.label.users.primary_department')}
              data={departments.map((department) => ({ value: department.id, label: department.name }))}
              value={model.primaryDepartmentId ?? null}
              onChange={(primaryDepartmentId) => setModel({ ...model, primaryDepartmentId })}
            />
            <TextInput
              maxLength={64}
              label={t('admin.label.users.position')}
              value={model.position ?? ''}
              onChange={(event) => setModel({ ...model, position: event.currentTarget.value })}
            />
          </SimpleGrid>
          <Radio.Group
            label={t('admin.label.users.role')}
            value={model.role ?? Role.User}
            onChange={(role) => setModel({ ...model, role: role as Role })}
          >
            <Group grow mt="xs">
              {Object.values(Role).map((role) => (
                <Radio
                  key={role}
                  value={role}
                  color={RoleColorMap.get(role)}
                  label={
                    <Text size="sm" fw={500}>
                      {role}
                    </Text>
                  }
                />
              ))}
            </Group>
          </Radio.Group>
          <Switch
            label={t('admin.label.users.active')}
            checked={model.active ?? true}
            onChange={(event) => setModel({ ...model, active: event.currentTarget.checked })}
          />
          <Grid grow>
            <Grid.Col span={6}>
              <StrengthPasswordInput
                value={model.password}
                onChange={(event) => setModel({ ...model, password: event.currentTarget.value })}
              />
            </Grid.Col>
            <Grid.Col span={6}>
              <PasswordInput
                required
                label={t('account.label.password_retype')}
                value={retypedPassword}
                error={retypedPassword.length > 0 && model.password !== retypedPassword}
                onChange={(event) => setRetypedPassword(event.currentTarget.value)}
              />
            </Grid.Col>
          </Grid>
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              {t('common.modal.cancel')}
            </Button>
            <Button
              type="submit"
              loading={busy}
              disabled={
                !model.realName ||
                !model.userName ||
                !model.email ||
                !model.password ||
                model.password !== retypedPassword
              }
            >
              {t('common.modal.confirm')}
            </Button>
          </Group>
        </Stack>
      </form>
    </DraggableModal>
  )
}
