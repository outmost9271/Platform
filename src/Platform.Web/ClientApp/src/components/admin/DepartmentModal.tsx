import { NumberInput, Stack, TextInput } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { showNotification } from '@mantine/notifications'
import { FC, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { DepartmentSelect } from '@Components/admin/DepartmentSelect'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { RoleAssignmentSection } from '@Components/admin/RoleAssignmentSection'
import { type EditorModalProps, useEditorLock } from '@Components/admin/useAdminEditor'
import { showErrorMsg } from '@Utils/Shared'
import { useSyncOnChange } from '@Hooks/useSyncOnChange'
import api, { DepartmentEditModel, DepartmentModel } from '@Api'

interface DepartmentModalProps extends EditorModalProps {
  department?: DepartmentModel
  defaultParentId?: string
  departments: DepartmentModel[]
  onSaved: () => void
}

interface LeaderOption {
  value: string
  label: string
}

const getLeaderOption = (department?: DepartmentModel): LeaderOption | null =>
  department?.leaderId ? { value: department.leaderId, label: department.leaderName ?? department.leaderId } : null

const getModel = (department?: DepartmentModel, defaultParentId?: string): DepartmentEditModel =>
  department
    ? {
        name: department.name,
        parentId: department.parentId,
        leaderId: department.leaderId,
        sortOrder: department.sortOrder,
      }
    : { name: '', parentId: defaultParentId ?? null, leaderId: null, sortOrder: 0 }

export const DepartmentModal: FC<DepartmentModalProps> = ({
  opened, department, defaultParentId, departments, onClose, onExitTransitionEnd, onSaved,
}) => {
  const rootId = departments.find((item) => !item.parentId)?.id
  const isHeadquarters = department !== undefined && department.id === rootId
  const initialParentId = defaultParentId ?? rootId
  const [model, setModel] = useState<DepartmentEditModel>(() => getModel(department, initialParentId))
  const { busy, saving, requestClose, beginSave, unlock, onRolesBusy } = useEditorLock(opened, onClose)
  const [leaderSearch, setLeaderSearch] = useState('')
  const [debouncedLeaderSearch] = useDebouncedValue(leaderSearch, 250)
  const [defaultLeaderOptions, setDefaultLeaderOptions] = useState<LeaderOption[]>([])
  const [leaderResults, setLeaderResults] = useState<{ query: string; options: LeaderOption[] }>()
  const [selectedLeader, setSelectedLeader] = useState(() => getLeaderOption(department))
  const { t } = useTranslation()

  useSyncOnChange([initialParentId], () => {
    if (!opened || department || !initialParentId) return
    setModel((current) => current.parentId ? current : { ...current, parentId: initialParentId })
  })

  useEffect(() => {
    if (!opened) return
    let cancelled = false

    const hint = debouncedLeaderSearch.trim()
    api.admin
      .adminSearchUsers(hint ? { hint } : undefined)
      .then((res) => {
        if (cancelled) return
        const options = res.data.data.map((user) => ({
          value: user.id!,
          label: user.realName ? `${user.realName} (${user.userName})` : (user.userName ?? user.email ?? user.id!),
        }))
        if (hint) setLeaderResults({ query: hint, options })
        else setDefaultLeaderOptions(options)
      })
      .catch((error) => {
        if (!cancelled) showErrorMsg(error, t)
      })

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

  const parentOptions = departments.filter((item) => !blockedParentIds.has(item.id))

  const resolvedLeaderOptions = useMemo(() => {
    const query = leaderSearch.trim()
    const options = !query ? defaultLeaderOptions : leaderResults?.query === query ? leaderResults.options : []
    if (!selectedLeader || options.some((option) => option.value === selectedLeader.value)) return options
    return [selectedLeader, ...options]
  }, [selectedLeader, defaultLeaderOptions, leaderResults, leaderSearch])

  const ready = !!model.name.trim()
  const save = async () => {
    if (!ready || !beginSave()) return
    try {
      const payload = { ...model, name: model.name.trim() }
      if (department) await api.department.departmentUpdate(department.id, payload)
      else await api.department.departmentCreate(payload)

      showNotification({ color: 'teal', message: t('admin.notification.departments.saved') })
      onSaved()
      onClose()
    } catch (error) {
      unlock()
      showErrorMsg(error, t)
    }
  }

  return (
    <DraggableModal
      opened={opened}
      onClose={requestClose}
      onExitTransitionEnd={onExitTransitionEnd}
      closeButtonProps={{ disabled: busy }}
      busy={busy}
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
            onChange={(event) => setModel({ ...model, name: event.currentTarget.value })}
          />
          {!isHeadquarters && (
            <DepartmentSelect
              label={t('admin.label.departments.parent')}
              departments={parentOptions}
              value={model.parentId ?? null}
              onChange={(parentId) => setModel({ ...model, parentId })}
            />
          )}
          <AppSelect
            searchable
            clearable
            label={t('admin.label.departments.leader')}
            placeholder={t('admin.placeholder.departments.leader')}
            data={resolvedLeaderOptions}
            value={model.leaderId ?? null}
            onSearchInput={setLeaderSearch}
            onChange={(leaderId, option) => {
              setModel({ ...model, leaderId })
              setSelectedLeader(leaderId ? option : null)
            }}
          />
          {!isHeadquarters && (
            <NumberInput
              min={0}
              max={10000}
              allowNegative={false}
              label={t('admin.label.departments.sort_order')}
              value={model.sortOrder ?? 0}
              onChange={(value) => setModel({ ...model, sortOrder: typeof value === 'number' ? value : 0 })}
            />
          )}
          {department && (
            <RoleAssignmentSection
              opened={opened}
              target="departments"
              id={department.id}
              name={department.name}
              onBusyChange={onRolesBusy}
            />
          )}
          <FormActions onCancel={requestClose} cancelLabel={t('common.modal.cancel')}
            submitLabel={t('common.modal.confirm')} saving={saving} submitDisabled={!ready} />
        </Stack>
      </form>
    </DraggableModal>
  )
}
