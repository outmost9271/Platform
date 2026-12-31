import {
  Avatar,
  Box,
  Group,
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
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { DepartmentSelect } from './DepartmentSelect'
import { RoleAssignmentSection } from './RoleAssignmentSection'
import { showErrorMsg } from '@Shared/api/clientErrors'
import { type EditorModalProps, useEditorLock } from '../hooks/useAdminEditor'
import { useUser } from '@App/session/useUser'
import api, { AdminUserInfoModel, DepartmentModel, Role, UserInfoModel } from '@Api'
import classes from '../Users.module.css'

export const RoleColorMap = new Map<Role, string>([
  [Role.Admin, 'blue'],
  [Role.User, 'green'],
])

interface UserEditModalProps extends EditorModalProps {
  title: string
  user: UserInfoModel
  departments: DepartmentModel[]
  onSaved: () => void
}

export const UserEditModal: FC<UserEditModalProps> = (props) => {
  const { user, departments, onSaved, ...modalProps } = props
  const { user: self } = useUser()
  const { busy, saving, requestClose, beginSave, unlock, onRolesBusy } = useEditorLock(modalProps.opened, modalProps.onClose)
  const [profile, setProfile] = useState<AdminUserInfoModel>(() => ({
    ...user,
    primaryDepartmentId: user.primaryDepartmentId ?? null,
  }))
  const { t } = useTranslation()
  const isSelf = self?.userId === user.id

  const save = async () => {
    if (!user.id || !beginSave()) return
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
      unlock()
      showErrorMsg(error, t)
    }
  }

  return (
    <DraggableModal
      {...modalProps}
      onClose={requestClose}
      closeButtonProps={{ disabled: busy }}
      busy={busy}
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
        <Box className={classes.profileRow}>
          <TextInput
            className={classes.profileField}
            label={t('account.label.real_name')}
            value={profile.realName ?? ''}
            disabled={user.isBuiltInAdministrator}
            onChange={(event) => setProfile({ ...profile, realName: event.currentTarget.value })}
          />
          <TextInput
            className={classes.profileField}
            required
            label={t('account.label.username')}
            value={profile.userName ?? ''}
            minLength={3}
            maxLength={15}
            disabled={user.isBuiltInAdministrator}
            onChange={(event) => setProfile({ ...profile, userName: event.currentTarget.value })}
          />
          <Avatar className={classes.profileAvatar} alt="avatar" radius="xl" size={70} src={user.avatar}>
            {(user.realName || user.userName)?.slice(0, 1) ?? 'U'}
          </Avatar>
        </Box>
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
            disabled={user.isBuiltInAdministrator && !isSelf}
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
        {user.id && user.role === Role.User && profile.role === Role.User && (
          <RoleAssignmentSection
            opened={modalProps.opened}
            target="users"
            id={user.id}
            name={user.realName || user.userName || ''}
            onBusyChange={onRolesBusy}
          />
        )}
        <FormActions onCancel={requestClose} cancelLabel={t('common.modal.cancel')}
          submitLabel={t('admin.button.save')} saving={saving} />
      </Stack>
    </DraggableModal>
  )
}
