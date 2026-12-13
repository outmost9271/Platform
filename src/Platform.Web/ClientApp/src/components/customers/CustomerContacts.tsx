import { Button, Group, Stack, Text, Textarea, TextInput, Title } from '@mantine/core'
import { useForm, type FormErrors } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmRowAction } from '@Components/ui/ConfirmRowAction'
import { RowAction } from '@Components/ui/RowAction'
import { Empty } from '@Components/Empty'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import classes from '@Styles/RecordList.module.css'
import { CustomerEditor } from './CustomerEditor'
import { CustomerPageResults } from './CustomerPageResults'
import { csrfOptions, loadContacts, saveContact, type Contact } from './customerModulesApi'
import { customerUrl } from './customersApi'
import { useCustomerPage } from './useCustomerPage'

const maxPhones = 10

function contactValues(contact?: Contact) {
  return {
    name: contact?.name ?? '',
    phones: contact?.phones.length ? [...contact.phones] : [''],
    position: contact?.position ?? '',
    salutation: contact?.salutation ?? '',
    notes: contact?.notes ?? '',
  }
}

export function PendingContacts() {
  const { t } = useTranslation()
  return (
    <Stack gap="md" component="section" aria-label={t('customerModules.contacts')} aria-busy="true" mih={212}>
      <Group mih="var(--app-form-field-size)">
        <Title order={3}>{t('customerModules.contacts')}</Title>
      </Group>
    </Stack>
  )
}

export function CustomerContacts({ customerId, requestToken }: { customerId: string; requestToken: string }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const url = `${customerUrl(customerId)}/contacts`
  const [opened, setOpened] = useState(false)
  const { result: data, notice, mutate, unavailable, phase, isValidating, removeFromCache } = useCustomerPage(
    url, loadContacts, { customerId, page, setPage, opened }
  )
  const [editing, setEditing] = useState<Contact | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const pending = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const revalidate = useRef(false)
  const form = useForm({
    initialValues: contactValues(),
    validate: ({ name, phones }) => {
      const errors: FormErrors = {}
      if (!name.trim() || name.length > 100) errors.name = t('customerModules.name_error')
      if (!phones.length || phones.length > maxPhones) {
        errors.phones = t('customerModules.phone_count_error', { max: maxPhones })
      }
      const numbers = phones.map((value) => value.trim())
      numbers.forEach((phone, index) => {
        const first = numbers.indexOf(phone)
        if (phone && first !== index) {
          errors[`phones.${index}`] = t('customerModules.duplicate_phone', { number: first + 1 })
        } else if (!/[0-9]/.test(phone) || !/^\+?[0-9()][0-9 ()xX#.-]{2,39}$/.test(phone)) {
          errors[`phones.${index}`] = t('customerModules.phone_error')
        }
      })
      return errors
    },
    // Editing or removing an earlier number can change both the error and the row it refers to.
    onValuesChange: () => {
      if (revalidate.current) form.validate()
    },
  })
  if (unavailable && opened) setOpened(false)
  const open = (contact?: Contact) => {
    revalidate.current = false
    form.setInitialValues(contactValues(contact))
    form.reset()
    setEditing(contact ?? null)
    setSaveError('')
    setOpened(true)
  }
  const remove = async (contact: Contact) => {
    if (!requestToken || pending.current.has(contact.id)) return
    pending.current.add(contact.id)
    setDeleting(new Set(pending.current))
    try {
      await axios.delete(`${url}/${contact.id}`, csrfOptions(requestToken))
      await removeFromCache(contact.id)
      notifications.show({ message: t('customerModules.contact_deleted'), color: 'teal' })
    } catch (error) {
      const status = axios.isAxiosError(error) && error.response?.status
      if (status === 404) {
        await removeFromCache(contact.id)
        notifications.show({ message: t('customerModules.missing'), color: 'orange' })
      } else {
        notifications.show({
          message: t(status === 409 ? 'serviceTickets.referenced' : 'customerModules.delete_error'),
          color: 'red',
        })
      }
    } finally {
      pending.current.delete(contact.id)
      setDeleting(new Set(pending.current))
    }
  }
  const submit = form.onSubmit(async (values) => {
    if (!opened || saving || unavailable || !requestToken) return
    if (editing) {
      const latest = data?.items.find((item) => item.id === editing.id && item.customerId === customerId)
      if (!latest || JSON.stringify(contactValues(latest)) !== JSON.stringify(form.getInitialValues())) {
        return setSaveError(t('customers.changed'))
      }
    }
    setSaving(true)
    setSaveError('')
    try {
      const input = {
        ...values,
        name: values.name.trim(),
        phones: values.phones.map((phone) => phone.trim()),
        salutation: values.salutation.trim(),
        position: values.position.trim(),
        notes: values.notes.trim(),
      }
      const { data: saved } = await saveContact(url, input, requestToken, editing?.id)
      if (editing) {
        await mutate((current) => current && {
          ...current,
          items: current.items.map((item) => item.id === saved.id && saved.customerId === customerId ? saved : item),
        })
      } else if (page === 1) void mutate()
      else setPage(1)
      setOpened(false)
      notifications.show({ message: t('customerModules.saved'), color: 'teal' })
    } catch (error) {
      setSaveError(
        t(
          axios.isAxiosError(error) && error.response?.status === 404
            ? 'customerModules.missing'
            : 'customers.save_error'
        )
      )
    } finally {
      setSaving(false)
    }
  }, (_errors, _values, event) => {
    const editor = event?.currentTarget
    requestAnimationFrame(() => {
      const field = editor?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
      field?.focus({ preventScroll: true })
      field?.scrollIntoView({ block: 'center' })
    })
  })
  return (
    <Stack gap="md" component="section" aria-label={t('customerModules.contacts')}>
      <Group justify="space-between">
        <Title order={3}>{t('customerModules.contacts')}</Title>
        {!unavailable && (
          <Button leftSection={<Icon path={mdiPlus} size={0.8} />} disabled={!requestToken || !data} onClick={() => open()}>
            {t('customerModules.add_contact')}
          </Button>
        )}
      </Group>
      {notice}
      <CustomerPageResults
        contacts page={page} setPage={setPage} total={data?.total} pending={phase === 'pending'} validating={isValidating}
      >
        {data && (
          data.items.length ? (
            <RecordList aria-label={t('customerModules.contacts')}>
              {data.items.map((contact) => (
                <RecordListItem
                  key={contact.id}
                  actions={
                    <Group gap={4} wrap="nowrap" aria-busy={deleting.has(contact.id)}>
                      <RowAction action="edit" label={t('customerModules.edit_contact')} disabled={deleting.has(contact.id)}
                        onClick={() => open(contact)} />
                      <ConfirmRowAction action="delete" label={t('customerModules.delete_contact')}
                        message={t('customerModules.delete_confirm', { name: contact.name })}
                        disabled={deleting.has(contact.id)} onConfirm={() => remove(contact)} />
                    </Group>
                  }
                >
                  <Stack gap={4} className={classes.name}>
                    <Text fw={600} className={classes.primaryName}>{contact.name}</Text>
                    {contact.phones.length ? (
                      contact.phones.map((phone, index) => (
                        <Text key={index} size="sm">
                          {t('customerModules.phone')}：{phone}
                        </Text>
                      ))
                    ) : (
                      <Text size="sm" c="orange">
                        {t('customerModules.missing_phone')}
                      </Text>
                    )}
                    {contact.salutation && (
                      <Text size="sm">
                        {t('customerModules.salutation')}：{contact.salutation}
                      </Text>
                    )}
                    {contact.position && (
                      <Text size="sm" c="dimmed">
                        {t('customerModules.position')}：{contact.position}
                      </Text>
                    )}
                    {contact.notes && (
                      <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap' }}>
                        {contact.notes}
                      </Text>
                    )}
                  </Stack>
                </RecordListItem>
              ))}
            </RecordList>
          ) : (
            <Empty appearance="compact" description={t('customerModules.empty_contacts')} />
          )
        )}
      </CustomerPageResults>
      <CustomerEditor
        title={t(editing ? 'customerModules.edit_contact' : 'customerModules.add_contact')}
        opened={opened}
        unavailable={unavailable}
        noValidate
        saving={saving}
        error={saveError}
        isDirty={() => form.isDirty() || form.isDirty('phones')}
        onClose={() => setOpened(false)}
        onSubmit={(event) => {
          revalidate.current = true
          submit(event)
        }}
      >
        <TextInput
          label={t('customerModules.name')}
          required
          maxLength={100}
          data-autofocus
          {...form.getInputProps('name')}
        />
        <Stack gap="xs" role="group" aria-label={t('customerModules.phone')}>
          {form.values.phones.map((_, index) => (
            <TextInput
              key={index}
              required
              label={t('customerModules.phone_number', { number: index + 1 })}
              aria-label={t('customerModules.phone_number', { number: index + 1 })}
              maxLength={40}
              rightSectionWidth={40}
              rightSection={<RowAction action="delete" label={t('customerModules.remove_phone')}
                disabled={form.values.phones.length === 1} onClick={() => form.removeListItem('phones', index)} />}
              {...form.getInputProps(`phones.${index}`)}
            />
          ))}
          {form.errors.phones && (
            <Text c="red" size="sm" role="alert">
              {form.errors.phones}
            </Text>
          )}
          <Button
            variant="subtle"
            leftSection={<Icon path={mdiPlus} size={0.8} />}
            disabled={form.values.phones.length >= maxPhones}
            onClick={() => form.insertListItem('phones', '')}
            style={{ alignSelf: 'flex-start' }}
          >
            {t('customerModules.add_phone')}
          </Button>
        </Stack>
        <TextInput
          label={t('customerModules.salutation')}
          placeholder={t('customerModules.salutation_placeholder')}
          maxLength={100}
          {...form.getInputProps('salutation')}
        />
        <TextInput label={t('customerModules.position')} maxLength={100} {...form.getInputProps('position')} />
        <Textarea
          label={t('customerModules.notes')}
          maxLength={1000}
          rows={3}
          resize="vertical"
          {...form.getInputProps('notes')}
        />
      </CustomerEditor>
    </Stack>
  )
}
