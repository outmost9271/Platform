import { Grid, Textarea, TextInput } from '@mantine/core'
import { useForm, type FormErrors } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AppSelect } from '@Shared/ui/AppSelect'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { moduleMutationOptions } from '@Shared/api/moduleApi'
import {
  channelTypes, cooperationFields, directoryUrl, partnerDraft, partnerUrl, responseStatus, type Directory, type Partner,
} from './partners'

export function usePartnerEditor({ kind, items, token, onSaved, onMissing, onDenied }: {
  kind: Directory
  items?: Partner[]
  token?: string
  onSaved: (saved: Partner, created: boolean) => void
  onMissing: (id: string) => void
  onDenied: () => void
}) {
  const { t } = useTranslation(undefined, { keyPrefix: kind })
  const [original, setOriginal] = useState<Partner>()
  const [opened, setOpened] = useState(false)
  const [error, setError] = useState('')
  const writing = useRef(false)
  const form = useForm({
    initialValues: partnerDraft(kind),
    validate: (values) => {
      const errors: FormErrors = {}
      if (!values.fullName.trim()) errors.fullName = t('requiredName')
      if (kind === 'channels' && (!values.channelType || !channelTypes.includes(values.channelType))) {
        errors.channelType = t('requiredType')
      }
      return errors
    },
  })
  const open = (item?: Partner) => {
    form.setInitialValues(partnerDraft(kind, item))
    form.reset()
    setOriginal(item)
    setError('')
    setOpened(true)
  }
  const submit = async (values: typeof form.values) => {
    if (!opened || !token || writing.current) return
    if (original) {
      if (!form.isDirty()) return setOpened(false)
      const current = items?.find(({ id }) => id === original.id)
      if (!current || Object.keys(values).some((key) => Reflect.get(current, key) !== Reflect.get(original, key))) {
        setError(t('changed'))
        return
      }
    }
    writing.current = true
    setError('')
    try {
      const options = moduleMutationOptions(token)
      const { data } = original
        ? await axios.put<Partner>(partnerUrl(kind, original.id), values, options)
        : await axios.post<Partner>(directoryUrl(kind), values, options)
      setOpened(false)
      onSaved(data, !original)
      notifications.show({ color: 'teal', message: t(original ? 'saved' : 'created') })
    } catch (exception) {
      const status = responseStatus(exception)
      if (status === 401 || status === 403) return onDenied()
      if (status === 409) {
        form.setFieldError('fullName', t('duplicate'))
        requestAnimationFrame(() => form.getInputNode('fullName')?.focus())
      } else {
        if (status === 404 && original) onMissing(original.id)
        setError(t(status === 404 ? 'missing' : 'saveError'))
      }
    } finally {
      writing.current = false
    }
  }

  const fullName = <TextInput required data-autofocus label={t('fullName')} maxLength={200} {...form.getInputProps('fullName')} />
  // Editing hands the same layer back to the record immediately. Creation exits to the toolbar as usual.
  const dialog = (!original || opened) && (
    <RecordEditor
      title={t(original ? 'edit' : 'add')}
      opened={opened}
      onClose={() => setOpened(false)}
      saving={form.submitting}
      isDirty={form.isDirty}
      error={error}
      onSubmit={(event) => form.onSubmit(submit, (errors) => form.getInputNode(Object.keys(errors)[0])?.focus())(event)}
    >
      {kind === 'suppliers' ? <>
        {fullName}
        <Textarea label={t('supplyScope')} maxLength={1000} autosize minRows={2} maxRows={5} {...form.getInputProps('supplyScope')} />
        <Grid>
          <Grid.Col span={5}>
            <TextInput label={t('phone')} maxLength={100} {...form.getInputProps('phone')} />
          </Grid.Col>
          <Grid.Col span={7}>
            <TextInput label={t('email')} maxLength={254} {...form.getInputProps('email')} />
          </Grid.Col>
        </Grid>
        <TextInput label={t('website')} maxLength={500} {...form.getInputProps('website')} />
        <TextInput label={t('address')} maxLength={500} {...form.getInputProps('address')} />
        <Textarea label={t('notes')} maxLength={2000} autosize minRows={2} maxRows={6} {...form.getInputProps('notes')} />
      </> : <>
        <Grid>
          <Grid.Col span={8}>{fullName}</Grid.Col>
          <Grid.Col span={4}>
            <AppSelect
              required
              allowDeselect={false}
              label={t('channelType')}
              placeholder={t('selectType')}
              data={channelTypes.map((value) => ({ value, label: t(`types.${value}`) }))}
              {...form.getInputProps('channelType')}
            />
          </Grid.Col>
        </Grid>
        <Textarea label={t('scale')} maxLength={2000} autosize minRows={2} maxRows={6} {...form.getInputProps('scale')} />
        <Textarea label={t('mainVendors')} maxLength={1000} autosize minRows={2} maxRows={5} {...form.getInputProps('mainVendors')} />
        {cooperationFields.map((field) => (
          <Textarea key={field} label={t(field)} maxLength={2000} autosize minRows={2} maxRows={6} {...form.getInputProps(field)} />
        ))}
      </>}
    </RecordEditor>
  )
  return { opened, open, dialog }
}
