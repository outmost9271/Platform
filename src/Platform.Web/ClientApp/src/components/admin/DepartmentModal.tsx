import { Button, Group, NumberInput, Stack, TextInput } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { showNotification } from '@mantine/notifications'
import { FC, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { DepartmentSelect } from '@Components/admin/DepartmentSelect'
import { OrganizationSelect } from '@Components/admin/OrganizationSelect'
import { RoleAssignmentSection } from '@Components/admin/RoleAssignmentSection'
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

interface LeaderOption {
  value: string
  label: string
}

const getLeaderOption = (department?: DepartmentModel): LeaderOption | null =>
  department?.leaderId ? { value: department.leaderId, label: department.leaderName ?? department.leaderId } : null

const getModel = (department?: DepartmentModel, rootId?: string): DepartmentEditModel =>
  department
    ? {
        name: department.name,
        parentId: department.parentId,
        leaderId: department.leaderId,
        sortOrder: department.sortOrder,
      }
    : { name: '', parentId: rootId ?? null, leaderId: null, sortOrder: 0 }

export const DepartmentModal: FC<DepartmentModalProps> = ({ opened, department, departments, onClose, onSaved }) => {
  const rootId = departments.find((item) => !item.parentId)?.id
  const isHeadquarters = department !== undefined && department.id === rootId
  const [model, setModel] = useState<DepartmentEditModel>(() => getModel(department, rootId))
  const [busy, setBusy] = useState(false)
  const [rolesBusy, setRolesBusy] = useState(false)
  const [leaderSearch, setLeaderSearch] = useState('')
  const [debouncedLeaderSearch] = useDebouncedValue(leaderSearch, 250)
  const [defaultLeaderOptions, setDefaultLeaderOptions] = useState<LeaderOption[]>([])
  const [leaderResults, setLeaderResults] = useState<{ query: string; options: LeaderOption[] }>()
  const [selectedLeader, setSelectedLeader] = useState(() => getLeaderOption(department))
  const { t } = useTranslation()

  useSyncOnChange([opened, department, rootId], () => {
    if (!opened) return
    setModel(getModel(department, rootId))
    setSelectedLeader(getLeaderOption(department))
    setLeaderSearch('')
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

  const save = async () => {
    if (busy || rolesBusy || !opened || !model.name.trim()) return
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
    <DraggableModal
      opened={opened}
      onClose={() => {
        if (!rolesBusy) onClose()
      }}
      busy={busy || rolesBusy}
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
          <OrganizationSelect
            formField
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
          {opened && department && (
            <RoleAssignmentSection
              key={department.id}
              target="departments"
              id={department.id}
              name={department.name}
              onBusyChange={setRolesBusy}
            />
          )}
          <Group justify="flex-end" data-form-actions>
            <Button variant="default" onClick={onClose}>
              {t('common.modal.cancel')}
            </Button>
            <Button type="submit" loading={busy} disabled={!model.name.trim()}>
              {t('common.modal.confirm')}
            </Button>
          </Group>
        </Stack>
      </form>
    </DraggableModal>
  )
}
