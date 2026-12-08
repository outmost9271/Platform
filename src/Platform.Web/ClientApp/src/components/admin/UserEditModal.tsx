import {
  Avatar,
  Button,
  Center,
  Grid,
  Group,
  ModalProps,
  Radio,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { mdiCheck } from '@mdi/js'
import { Icon } from '@mdi/react'
import dayjs from 'dayjs'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { DepartmentSelect } from '@Components/admin/DepartmentSelect'
import { RoleAssignmentSection } from '@Components/admin/RoleAssignmentSection'
import { showErrorMsg } from '@Utils/Shared'
import { useSyncOnChange } from '@Hooks/useSyncOnChange'
import { useUser } from '@Hooks/useUser'
import api, { AdminUserInfoModel, DepartmentModel, Role, UserInfoModel } from '@Api'

export const RoleColorMap = new Map<Role, string>([
  [Role.Admin, 'blue'],
  [Role.User, 'green'],
])

interface UserEditModalProps extends ModalProps {
  user: UserInfoModel
  departments: DepartmentModel[]
  onSaved: () => void
}

export const UserEditModal: FC<UserEditModalProps> = (props) => {
  const { user, departments, onSaved, ...modalProps } = props
  const { user: self } = useUser()
  const [busy, setBusy] = useState(false)
  const [rolesBusy, setRolesBusy] = useState(false)
  const [profile, setProfile] = useState<AdminUserInfoModel>(() => ({
    ...user,
    primaryDepartmentId: user.primaryDepartmentId ?? null,
  }))
  const { t } = useTranslation()
  const isSelf = self?.userId === user.id

  useSyncOnChange([user, modalProps.opened], () => {
    if (!modalProps.opened) return
    setProfile({ ...user, primaryDepartmentId: user.primaryDepartmentId ?? null })
  })

  const save = async () => {
    if (busy || rolesBusy || !modalProps.opened || !user.id) return
    setBusy(true)
    try {
      const activationChanged = profile.active !== user.active
      // Changing the email clears its confirmation; keep an already active account active.
      const keepActiveAfterEmailChange = user.active && profile.email !== user.email
      const payload = {
        ...profile,
        primaryDepartmentId: profile.primaryDepartmentId ?? null,
        phone: profile.phone === user.phone ? undefined : profile.phone?.trim() || null,
        active: activationChanged || keepActiveAfterEmailChange ? profile.active : undefined,
      }
      await api.admin.adminUpdateUserInfo(user.id, payload)
      showNotification({
        color: 'teal',
        message: t('admin.notification.users.updated'),
        icon: <Icon path={mdiCheck} size={1} />,
      })
      onSaved()
      modalProps.onClose()
    } catch (error) {
      showErrorMsg(error, t)
    } finally {
      setBusy(false)
    }
  }

  return (
    <DraggableModal
      {...modalProps}
      onClose={() => {
        if (!rolesBusy) modalProps.onClose()
      }}
      busy={busy || rolesBusy}
      size="xl"
    >
      <Stack
        component="form"
        gap="md"
        mt={15}
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Grid grow align="center">
          <Grid.Col span={9}>
            <SimpleGrid cols={2}>
              <TextInput
                label={t('account.label.real_name')}
                value={profile.realName ?? ''}
                disabled={user.isBuiltInAdministrator}
                onChange={(event) => setProfile({ ...profile, realName: event.currentTarget.value })}
              />
              <TextInput
                required
                label={t('account.label.username')}
                value={profile.userName ?? ''}
                minLength={3}
                maxLength={15}
                disabled={user.isBuiltInAdministrator}
                onChange={(event) => setProfile({ ...profile, userName: event.currentTarget.value })}
              />
            </SimpleGrid>
          </Grid.Col>
          <Grid.Col span={3}>
            <Center>
              <Avatar alt="avatar" radius="xl" size={70} src={user.avatar}>
                {(user.realName || user.userName)?.slice(0, 1) ?? 'U'}
              </Avatar>
            </Center>
          </Grid.Col>
        </Grid>
        <Radio.Group
          label={t('admin.label.users.role')}
          value={profile.role}
          onChange={(role) => setProfile({ ...profile, role: role as Role })}
        >
          <Group grow mt="xs">
            {Object.values(Role).map((role) => (
              <Radio
                key={role}
                value={role}
                label={
                  <Text size="sm" fw={500}>
                    {role}
                  </Text>
                }
                color={RoleColorMap.get(role)}
                disabled={isSelf || user.isBuiltInAdministrator}
              />
            ))}
          </Group>
        </Radio.Group>
        <Switch
          label={t('admin.label.users.active')}
          checked={profile.active ?? false}
          disabled={isSelf || user.isBuiltInAdministrator}
          onChange={(event) => setProfile({ ...profile, active: event.currentTarget.checked })}
        />
        <SimpleGrid cols={2}>
          <TextInput
            required
            label={t('account.label.email')}
            type="email"
            value={profile.email ?? ''}
            onChange={(event) => setProfile({ ...profile, email: event.currentTarget.value })}
          />
          <TextInput
            label={t('account.label.phone')}
            type="tel"
            value={profile.phone ?? ''}
            onChange={(event) => setProfile({ ...profile, phone: event.currentTarget.value })}
          />
          <DepartmentSelect
            clearable
            label={t('admin.label.users.primary_department')}
            departments={departments}
            value={profile.primaryDepartmentId ?? null}
            onChange={(primaryDepartmentId) => setProfile({ ...profile, primaryDepartmentId })}
          />
          <TextInput
            maxLength={64}
            label={t('admin.label.users.position')}
            value={profile.position ?? ''}
            onChange={(event) => setProfile({ ...profile, position: event.currentTarget.value })}
          />
        </SimpleGrid>
        <Textarea
          label={t('account.label.bio')}
          value={profile.bio ?? ''}
          autosize
          minRows={2}
          maxRows={4}
          onChange={(event) => setProfile({ ...profile, bio: event.currentTarget.value })}
        />
        <SimpleGrid cols={2}>
          <Group justify="space-between">
            <Text size="sm" fw={500}>
              {t('common.label.ip')}
            </Text>
            <Text size="sm" ff="monospace">
              {user.ip}
            </Text>
          </Group>
          <Group justify="space-between">
            <Text size="sm" fw={500}>
              {t('admin.label.users.last_visit')}
            </Text>
            <Text size="sm" ff="monospace">
              {dayjs(user.lastVisitedUtc).format('YYYY-MM-DD HH:mm:ss')}
            </Text>
          </Group>
        </SimpleGrid>
        {modalProps.opened && user.id && user.role === Role.User && profile.role === Role.User && (
          <RoleAssignmentSection
            key={user.id}
            target="users"
            id={user.id}
            name={user.realName || user.userName || ''}
            onBusyChange={setRolesBusy}
          />
        )}
        <Group justify="flex-end" data-form-actions>
          <Button variant="default" onClick={modalProps.onClose}>
            {t('common.modal.cancel')}
          </Button>
          <Button type="submit" loading={busy}>
            {t('admin.button.save')}
          </Button>
        </Group>
      </Stack>
    </DraggableModal>
  )
}
