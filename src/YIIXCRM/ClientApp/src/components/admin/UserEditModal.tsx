import {
  Avatar,
  Button,
  Center,
  Grid,
  Group,
  Modal,
  ModalProps,
  Radio,
  SimpleGrid,
  Stack,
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
import { OrganizationSelect } from '@Components/admin/OrganizationSelect'
import { showErrorMsg } from '@Utils/Shared'
import { useSyncOnChange } from '@Hooks/useSyncOnChange'
import { useUser } from '@Hooks/useUser'
import api, { AdminUserInfoModel, DepartmentModel, Role, UserInfoModel } from '@Api'

export const RoleColorMap = new Map<Role, string>([
  [Role.Admin, 'blue'],
  [Role.User, 'green'],
  [Role.Monitor, 'yellow'],
  [Role.Banned, 'red'],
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
    if (!user.id) return
    setBusy(true)
    try {
      const payload = { ...profile, primaryDepartmentId: profile.primaryDepartmentId ?? null }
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
    <Modal {...modalProps} size="xl">
      <Stack gap="md" mt={15}>
        <Grid grow align="center">
          <Grid.Col span={9}>
            <SimpleGrid cols={2}>
              <TextInput
                label={t('account.label.real_name')}
                value={profile.realName ?? ''}
                disabled={busy || user.isBuiltInAdministrator}
                onChange={(event) => setProfile({ ...profile, realName: event.currentTarget.value })}
              />
              <TextInput
                label={t('account.label.username')}
                value={profile.userName ?? ''}
                minLength={3}
                maxLength={15}
                disabled={busy || user.isBuiltInAdministrator}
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
                disabled={busy || isSelf || user.isBuiltInAdministrator}
              />
            ))}
          </Group>
        </Radio.Group>
        <SimpleGrid cols={2}>
          <TextInput
            label={t('account.label.email')}
            type="email"
            value={profile.email ?? ''}
            disabled={busy}
            onChange={(event) => setProfile({ ...profile, email: event.currentTarget.value })}
          />
          <TextInput
            label={t('account.label.phone')}
            type="tel"
            value={profile.phone ?? ''}
            disabled={busy}
            onChange={(event) => setProfile({ ...profile, phone: event.currentTarget.value })}
          />
          <OrganizationSelect
            searchable
            clearable
            label={t('admin.label.users.primary_department')}
            description={t('admin.content.users.unassigned_hint')}
            data={departments.map((department) => ({ value: department.id, label: department.name }))}
            value={profile.primaryDepartmentId ?? null}
            disabled={busy}
            onChange={(primaryDepartmentId) => setProfile({ ...profile, primaryDepartmentId })}
          />
          <TextInput
            maxLength={64}
            label={t('admin.label.users.position')}
            value={profile.position ?? ''}
            disabled={busy}
            onChange={(event) => setProfile({ ...profile, position: event.currentTarget.value })}
          />
        </SimpleGrid>
        <Textarea
          label={t('account.label.bio')}
          value={profile.bio ?? ''}
          autosize
          minRows={2}
          maxRows={4}
          disabled={busy}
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
        <Group justify="flex-end">
          <Button variant="default" onClick={modalProps.onClose} disabled={busy}>
            {t('common.modal.cancel')}
          </Button>
          <Button onClick={save} loading={busy}>
            {t('admin.button.save')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
