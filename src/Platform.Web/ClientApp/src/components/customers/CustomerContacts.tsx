import { Button, Group, Stack, Text, Textarea, TextInput, Title } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmRowAction } from '@Components/ui/ConfirmRowAction'
import { RowAction } from '@Components/ui/RowAction'
import { Empty } from '@Components/Empty'
import { ListFooter } from '@Components/ui/ListFooter'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import classes from '@Styles/RecordList.module.css'
import { CustomerEditor } from './CustomerEditor'
import { csrfOptions, loadContacts, saveContact, type Contact } from './customerModulesApi'
import { customerUrl } from './customersApi'
import { useCustomerResource } from './useCustomerResource'

function contactValues(contact?: Contact) {
  return {
    name: contact?.name ?? '',
    phones: contact?.phones.length ? [...contact.phones] : [''],
    position: contact?.position ?? '',
    salutation: contact?.salutation ?? '',
    notes: contact?.notes ?? '',
  }
}

export function CustomerContacts({ customerId, requestToken }: { customerId: string; requestToken: string }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const url = `${customerUrl(customerId)}/contacts`
  const { data, notice, mutate, unavailable } = useCustomerResource(`${url}?page=${page}`, loadContacts, customerId)
  const [opened, setOpened] = useState(false)
  const [editing, setEditing] = useState<Contact | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const pending = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const form = useForm({
    initialValues: contactValues(),
    validate: {
      name: (value) => (!value.trim() || value.length > 100 ? t('customerModules.name_error') : null),
      phones: (values) =>
        values.length < 1 ||
        values.length > 10 ||
        values.some((value) => !/[0-9]/.test(value) || !/^\+?[0-9()][0-9 ()xX#.-]{2,39}$/.test(value.trim()))
          ? t('customerModules.phone_error')
          : new Set(values.map((value) => value.trim())).size !== values.length
            ? t('customerModules.duplicate_phone')
            : null,
    },
  })
  if (unavailable && opened) setOpened(false)
  const open = (contact?: Contact) => {
    form.setInitialValues(contactValues(contact))
    form.reset()
    setEditing(contact ?? null)
    setSaveError('')
    setOpened(true)
  }
  const refresh = async () => {
    const latest = await mutate().catch(() => undefined)
    if (latest) setPage((current) => Math.min(current, Math.max(1, Math.ceil(latest.total / 30))))
  }
  const remove = async (contact: Contact) => {
    if (pending.current.has(contact.id)) return
    pending.current.add(contact.id)
    setDeleting(new Set(pending.current))
    try {
      await axios.delete(`${url}/${contact.id}`, csrfOptions(requestToken))
      notifications.show({ message: t('customerModules.contact_deleted'), color: 'teal' })
      await refresh()
    } catch (error) {
      notifications.show({
        message: t(
          axios.isAxiosError(error) && error.response?.status === 409
            ? 'serviceTickets.referenced'
            : 'customerModules.delete_error'
        ),
        color: 'red',
      })
      if (axios.isAxiosError(error) && error.response?.status === 404) await refresh()
    } finally {
      pending.current.delete(contact.id)
      setDeleting(new Set(pending.current))
    }
  }
  const submit = form.onSubmit(async (values) => {
    if (saving || unavailable) return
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
  })
  return (
    <Stack gap="md" component="section" aria-label={t('customerModules.contacts')}>
      <Group justify="space-between">
        <Title order={3}>{t('customerModules.contacts')}</Title>
        {!unavailable && (
          <Button leftSection={<Icon path={mdiPlus} size={0.8} />} onClick={() => open()}>
            {t('customerModules.add_contact')}
          </Button>
        )}
      </Group>
      {notice}
      {data && (
        <>
          {data.items.length ? (
            <RecordList aria-label={t('customerModules.contacts')}>
              {data.items.map((contact) => (
                <RecordListItem key={contact.id}>
                  <Stack gap={4} className={classes.name}>
                    <Group gap="xs">
                      <Text fw={600}>{contact.name}</Text>
                    </Group>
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
                  <Group gap={4} wrap="nowrap" className={classes.actions} aria-busy={deleting.has(contact.id)}>
                    <RowAction action="edit" label={t('customerModules.edit_contact')} disabled={deleting.has(contact.id)}
                      onClick={() => open(contact)} />
                    <ConfirmRowAction action="delete" label={t('customerModules.delete_contact')}
                      message={t('customerModules.delete_confirm', { name: contact.name })}
                      disabled={deleting.has(contact.id)} onConfirm={() => remove(contact)} />
                  </Group>
                </RecordListItem>
              ))}
            </RecordList>
          ) : (
            <Empty appearance="compact" description={t('customerModules.empty_contacts')} />
          )}
          <ListFooter total={data.total} page={page} onPageChange={setPage}>
            {t('customerModules.total', { count: data.total })}
          </ListFooter>
        </>
      )}
      <CustomerEditor
        title={t(editing ? 'customerModules.edit_contact' : 'customerModules.add_contact')}
        opened={opened && !unavailable}
        saving={saving}
        error={saveError}
        isDirty={() => form.isDirty() || form.isDirty('phones')}
        onClose={() => setOpened(false)}
        onSubmit={submit}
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
            disabled={form.values.phones.length >= 10}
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
