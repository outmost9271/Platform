import { Button, Group, Modal, NumberInput, Select, Stack, TextInput } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { showNotification } from '@mantine/notifications'
import { FC, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { showErrorMsg } from '@Utils/Shared'
import { useSyncOnChange } from '@Hooks/useSyncOnChange'
import api, { DepartmentEditModel, DepartmentModel } from '@Api'

interface DepartmentModalProps {
  opened: boolean
  department?: DepartmentModel
  departments: DepartmentModel[]
  onClose: () => void
  onSaved: () => Promise<void> | void
}

const emptyModel: DepartmentEditModel = { name: '', parentId: null, leaderId: null, sortOrder: 0 }
const getModel = (department?: DepartmentModel): DepartmentEditModel =>
  department
    ? {
        name: department.name,
        parentId: department.parentId,
        leaderId: department.leaderId,
        sortOrder: department.sortOrder,
      }
    : { ...emptyModel }

export const DepartmentModal: FC<DepartmentModalProps> = ({ opened, department, departments, onClose, onSaved }) => {
  const [model, setModel] = useState<DepartmentEditModel>(() => getModel(department))
  const [busy, setBusy] = useState(false)
  const [leaderSearch, setLeaderSearch] = useState('')
  const [debouncedLeaderSearch] = useDebouncedValue(leaderSearch, 250)
  const [leaderOptions, setLeaderOptions] = useState<{ value: string; label: string }[]>([])
  const { t } = useTranslation()

  useSyncOnChange([opened, department], () => {
    if (!opened) return
    setModel(getModel(department))
    setLeaderSearch('')
  })

  useEffect(() => {
    if (!opened) return
    let cancelled = false

    api.admin
      .adminSearchUsers({ hint: debouncedLeaderSearch })
      .then((res) => {
        if (cancelled) return
        setLeaderOptions(
          res.data.data.map((user) => ({
            value: user.id!,
            label: user.realName ? `${user.realName} (${user.userName})` : (user.userName ?? user.email ?? user.id!),
          }))
        )
      })
      .catch((error) => showErrorMsg(error, t))

    return () => {
      cancelled = true
    }
  }, [opened, debouncedLeaderSearch])

  const blockedParentIds = useMemo(() => {
    const blocked = new Set<string>(department ? [department.id] : [])
    let changed = true
    while (changed) {
      changed = false
      for (const item of departments) {
        if (item.parentId && blocked.has(item.parentId) && !blocked.has(item.id)) {
          blocked.add(item.id)
          changed = true
        }
      }
    }
    return blocked
  }, [department, departments])

  const parentOptions = departments
    .filter((item) => !blockedParentIds.has(item.id))
    .map((item) => ({ value: item.id, label: item.name }))

  const resolvedLeaderOptions = useMemo(() => {
    if (!department?.leaderId || leaderOptions.some((option) => option.value === department.leaderId))
      return leaderOptions

    return [
      {
        value: department.leaderId,
        label: department.leaderName ?? department.leaderId,
      },
      ...leaderOptions,
    ]
  }, [department, leaderOptions])

  const save = async () => {
    if (!model.name.trim()) return
    setBusy(true)
    try {
      const payload = { ...model, name: model.name.trim() }
      if (department) await api.department.departmentUpdate(department.id, payload)
      else await api.department.departmentCreate(payload)

      showNotification({ color: 'teal', message: t('admin.notification.departments.saved') })
      await onSaved()
      onClose()
    } catch (error) {
      showErrorMsg(error, t)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size="lg"
      title={t(department ? 'admin.button.departments.edit' : 'admin.button.departments.add')}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Stack>
          <TextInput
            required
            maxLength={64}
            label={t('admin.label.departments.name')}
            value={model.name}
            disabled={busy}
            onChange={(event) => setModel({ ...model, name: event.currentTarget.value })}
          />
          <Select
            searchable
            clearable
            label={t('admin.label.departments.parent')}
            description={t('admin.content.departments.root_hint')}
            data={parentOptions}
            value={model.parentId ?? null}
            disabled={busy}
            onChange={(parentId) => setModel({ ...model, parentId })}
          />
          <Select
            searchable
            clearable
            label={t('admin.label.departments.leader')}
            placeholder={t('admin.placeholder.departments.leader')}
            data={resolvedLeaderOptions}
            value={model.leaderId ?? null}
            searchValue={leaderSearch}
            onSearchChange={setLeaderSearch}
            disabled={busy}
            onChange={(leaderId) => setModel({ ...model, leaderId })}
          />
          <NumberInput
            min={0}
            max={10000}
            allowNegative={false}
            label={t('admin.label.departments.sort_order')}
            value={model.sortOrder ?? 0}
            disabled={busy}
            onChange={(value) => setModel({ ...model, sortOrder: typeof value === 'number' ? value : 0 })}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={busy}>
              {t('common.modal.cancel')}
            </Button>
            <Button type="submit" loading={busy} disabled={!model.name.trim()}>
              {t('common.modal.confirm')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
