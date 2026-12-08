import { Button, Group, Stack, TextInput } from '@mantine/core'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { DepartmentSelect } from '@Components/admin/DepartmentSelect'
import { subtreeIds } from '@Utils/Organization'
import { showErrorMsg } from '@Utils/Shared'
import api, { RoleGroupModel } from '@Api'

interface RoleGroupFormProps {
  groups: RoleGroupModel[]
  activeId: string
  group?: RoleGroupModel
  onClose: () => void
  onSaved: (group: RoleGroupModel) => void
}

export const RoleGroupForm: FC<RoleGroupFormProps> = ({ groups, activeId, group, onClose, onSaved }) => {
  const { t } = useTranslation()
  const root = group !== undefined && !group.parentId
  const [name, setName] = useState(group?.name ?? '')
  const [parentId, setParentId] = useState<string | null>(root ? null : (group?.parentId ?? activeId))
  const [busy, setBusy] = useState(false)
  const blocked = group ? subtreeIds(groups, group.id) : new Set<string>()
  const save = async () => {
    if (busy || !name.trim() || (!root && !parentId)) return
    setBusy(true)
    try {
      const { data } = await api.admin.adminSaveRoleGroup({ name: name.trim(), parentId }, group?.id)
      onSaved(data)
      onClose()
    } catch (error) {
      showErrorMsg(error, t)
    } finally {
      setBusy(false)
    }
  }
  return (
    <DraggableModal
      opened
      busy={busy}
      onClose={() => {
        if (!busy) onClose()
      }}
      size="lg"
      title={t(group ? 'admin.roleGroups.edit' : 'admin.roleGroups.add')}
    >
      <Stack
        component="form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <TextInput
          required
          maxLength={128}
          label={t('admin.roleGroups.name')}
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
        />
        {!root && (
          <DepartmentSelect
            roleGroups
            departments={groups.filter((item) => !blocked.has(item.id))}
            label={t('admin.roleGroups.parent')}
            value={parentId}
            onChange={setParentId}
          />
        )}
        <Group justify="flex-end" data-form-actions>
          <Button variant="default" onClick={onClose}>
            {t('common.modal.cancel')}
          </Button>
          <Button type="submit" loading={busy} disabled={!name.trim()}>
            {t('admin.button.save')}
          </Button>
        </Group>
      </Stack>
    </DraggableModal>
  )
}
