import { Text, TextInput } from '@mantine/core'
import { useForm } from '@mantine/form'
import axios from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isForbiddenError, isUnauthorizedError } from '@Shared/api/httpError'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { saveGroup, type PerformanceGroup } from '../api/performanceGroups'
import { useEditorLock } from '../hooks/useAdminEditor'

interface EditorProps {
  original?: PerformanceGroup
  users: Map<string, string>
  token: string
  changed: boolean
  onClose: () => void
  onSaved: (group: PerformanceGroup) => void
  onDenied: (error: unknown) => void
  refresh: () => void
}

export function PerformanceGroupEditor({ original, users, token, changed, onClose, onSaved, onDenied, refresh }: EditorProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'admin.performanceGroups' })
  const { t: common } = useTranslation()
  const [failure, setFailure] = useState<'invalid' | 'changed' | 'unknown'>()
  const lock = useEditorLock(true, onClose)
  const form = useForm({
    initialValues: {
      name: original?.name ?? '',
      leaderId: original?.leaderId ?? null,
      memberIds: original?.memberIds ?? [],
      reviewerIds: original?.reviewerIds ?? [],
    },
    onValuesChange: () => { if (failure === 'invalid') setFailure(undefined) },
    validate: {
      name: (name) => name.trim() ? null : common('common.error.empty'),
      leaderId: (id) => id ? null : common('common.error.empty'),
      reviewerIds: (ids) => ids.length ? null : common('common.error.empty'),
    },
  })
  const { leaderId, memberIds, reviewerIds } = form.values
  const selected = new Set([leaderId, ...memberIds, ...reviewerIds])
  const available = Array.from(users, ([value, label]) => ({ value, label })).filter(({ value }) => !selected.has(value))
  // Unavailable accounts remain removable, but never return to the candidate list.
  const choices = (ids: string[]) => [
    ...ids.map((value) => ({ value, label: users.get(value) ?? t('unavailable') })),
    ...available,
  ]
  const unavailable = [...selected].some((id) => id !== null && !users.has(id))
  const blocked = !token || !form.isDirty() || unavailable || changed || failure === 'changed' || failure === 'unknown'
  const submit = async (values: typeof form.values) => {
    if (blocked || !values.leaderId || !lock.beginSave()) return
    setFailure(undefined)
    try {
      const saved = await saveGroup({ ...values, leaderId: values.leaderId, name: values.name.trim() }, token, original)
      onSaved(saved)
    } catch (error) {
      if (isUnauthorizedError(error) || isForbiddenError(error)) return onDenied(error)
      const response = axios.isAxiosError<{ code?: string }>(error) ? error.response : undefined
      if (response?.status === 409 && response.data?.code === 'duplicate_name') {
        form.setFieldError('name', t('duplicate'))
        return
      }
      const status = response?.status
      setFailure(!status || status >= 500 ? 'unknown' : status === 409 || status === 404 ? 'changed' : 'invalid')
      refresh()
    } finally {
      lock.unlock()
    }
  }
  const selection = {
    searchable: true, clearable: true, openOnFocus: false, disabled: lock.saving,
    nothingFoundMessage: common('admin.content.nothing_found'),
  }
  const message = failure === 'unknown' ? failure : changed ? 'changed' : failure
  return (
    <RecordEditor opened title={t(original ? 'edit' : 'add')} saving={lock.saving} onClose={lock.requestClose}
      isDirty={form.isDirty} submitDisabled={blocked} error={message ? t(message) : unavailable ? t('invalid') : ''}
      onSubmit={form.onSubmit(submit, (errors) => form.getInputNode(Object.keys(errors)[0])?.focus())}>
      <TextInput required data-autofocus label={t('name')} maxLength={100} disabled={lock.saving} {...form.getInputProps('name')} />
      <AppSelect {...selection} required label={t('leader')} data={leaderId && users.has(leaderId) ? choices([leaderId]) : available}
        placeholder={leaderId && !users.has(leaderId) ? t('unavailable') : undefined} {...form.getInputProps('leaderId')} />
      <AppMultiSelect {...selection} hidePickedOptions label={t('members')} description={t('members_hint')}
        maxValues={99} data={choices(memberIds)} {...form.getInputProps('memberIds')} />
      <AppMultiSelect {...selection} hidePickedOptions required aria-required label={t('reviewers')} description={t('reviewers_hint')}
        data={choices(reviewerIds)} {...form.getInputProps('reviewerIds')} />
      <Text size="sm" c="dimmed">{t('access')}</Text>
    </RecordEditor>
  )
}
