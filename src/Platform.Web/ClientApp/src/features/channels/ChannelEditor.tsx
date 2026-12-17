import { Grid, Textarea, TextInput } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AppSelect } from '@Shared/ui/AppSelect'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { moduleMutationOptions } from '@Shared/api/moduleApi'
import { channelDraft, channelsUrl, channelTypes, channelUrl, cooperationFields, responseStatus, type Channel } from './channels'

export function useChannelEditor({ items, token, showingFollowUps, onSaved, onMissing, onDenied }: {
  items?: Channel[]
  showingFollowUps: boolean
  token?: string
  onSaved: (saved: Channel, created: boolean) => void
  onMissing: (id: string) => void
  onDenied: () => void
}) {
  const { t } = useTranslation()
  const [original, setOriginal] = useState<Channel>()
  const [opened, setOpened] = useState(false)
  if (opened && showingFollowUps) setOpened(false)
  const [error, setError] = useState('')
  const writing = useRef(false)
  const form = useForm({
    initialValues: channelDraft(),
    validate: {
      fullName: (name) => name.trim() ? null : t('channels.requiredName'),
      channelType: (type) => type && channelTypes.includes(type) ? null : t('channels.requiredType'),
    },
  })
  const open = (channel?: Channel) => {
    form.setInitialValues(channelDraft(channel))
    form.reset()
    setOriginal(channel)
    setError('')
    setOpened(true)
  }
  const submit = async (values: typeof form.values) => {
    if (!opened || !token || writing.current) return
    if (original) {
      if (!form.isDirty()) return setOpened(false)
      const current = items?.find(({ id }) => id === original.id)
      const fields = Object.keys(values) as (keyof typeof values)[]
      if (!current || fields.some((key) => current[key] !== original[key])) {
        setError(t('channels.changed'))
        return
      }
    }
    writing.current = true
    setError('')
    try {
      const options = moduleMutationOptions(token)
      const { data } = original
        ? await axios.put<Channel>(channelUrl(original.id), values, options)
        : await axios.post<Channel>(channelsUrl, values, options)
      setOpened(false)
      onSaved(data, !original)
      notifications.show({ color: 'teal', message: t(original ? 'channels.saved' : 'channels.created') })
    } catch (exception) {
      const status = responseStatus(exception)
      if (status === 401 || status === 403) return onDenied()
      if (status === 409) {
        form.setFieldError('fullName', t('channels.duplicate'))
        requestAnimationFrame(() => form.getInputNode('fullName')?.focus())
      } else {
        if (status === 404 && original) onMissing(original.id)
        setError(t(status === 404 ? 'channels.missing' : 'channels.saveError'))
      }
    } finally {
      writing.current = false
    }
  }

  // Editing hands the same layer back to the record immediately. Creation exits to the toolbar as usual.
  const dialog = (!original || opened) && (
    <RecordEditor
      title={t(original ? 'channels.edit' : 'channels.add')}
      recordParam="channelId"
      opened={opened}
      onClose={() => setOpened(false)}
      saving={form.submitting}
      isDirty={form.isDirty}
      error={error}
      onSubmit={(event) => form.onSubmit(submit, (errors) => form.getInputNode(Object.keys(errors)[0])?.focus())(event)}
    >
      <Grid>
        <Grid.Col span={8}>
          <TextInput required data-autofocus label={t('channels.fullName')} maxLength={200} {...form.getInputProps('fullName')} />
        </Grid.Col>
        <Grid.Col span={4}>
          <AppSelect
            required
            allowDeselect={false}
            label={t('channels.channelType')}
            placeholder={t('channels.selectType')}
            data={channelTypes.map((value) => ({ value, label: t(`channels.types.${value}`) }))}
            {...form.getInputProps('channelType')}
          />
        </Grid.Col>
      </Grid>
      <TextInput label={t('channels.scale')} maxLength={200} {...form.getInputProps('scale')} />
      <Textarea label={t('channels.mainVendors')} maxLength={1000} autosize minRows={2} maxRows={5} {...form.getInputProps('mainVendors')} />
      {cooperationFields.map((field) => (
        <Textarea key={field} label={t(`channels.${field}`)} maxLength={2000} autosize minRows={2} maxRows={6} {...form.getInputProps(field)} />
      ))}
    </RecordEditor>
  )
  return { opened, open, dialog }
}
