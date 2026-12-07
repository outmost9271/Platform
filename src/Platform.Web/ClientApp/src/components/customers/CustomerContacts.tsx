import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Group,
  Pagination,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiDeleteOutline, mdiPencilOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { ActionIconWithConfirm } from '@Components/ActionIconWithConfirm'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import actionClasses from '@Styles/ActionIcons.module.css'
import classes from '@Styles/Customers.module.css'
import { csrfOptions, loadContacts, saveContact, type Contact } from './customerModulesApi'

const emptyContact = { name: '', phones: [''], salutation: '', position: '', notes: '' }
export function CustomerContacts({ customerId, requestToken }: { customerId: string; requestToken: string }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const url = `/api/customers/${customerId}/contacts`
  const { data, error, isLoading, mutate } = useSWR(`${url}?page=${page}`, loadContacts, { keepPreviousData: false })
  const [opened, setOpened] = useState(false)
  const [editing, setEditing] = useState<Contact | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const pending = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const form = useForm({
    initialValues: emptyContact,
    validate: {
      name: (value) => (!value.trim() || value.length > 100 ? t('customerModules.name_error') : null),
      phones: (values) =>
        values.length < 1 ||
        values.length > 10 ||
        values.some((value) => !/[0-9]/.test(value) || !/^\+?[0-9()][0-9 ()xX#.\-]{2,39}$/.test(value.trim()))
          ? t('customerModules.phone_error')
          : new Set(values.map((value) => value.trim())).size !== values.length
            ? t('customerModules.duplicate_phone')
            : null,
    },
  })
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
    if (saving) return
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
      await saveContact(url, input, requestToken, editing?.id)
      setOpened(false)
      notifications.show({ message: t('customerModules.saved'), color: 'teal' })
      if (editing || page === 1) await refresh()
      else setPage(1)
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
        <Button
          leftSection={<Icon path={mdiPlus} size={0.8} />}
          onClick={() => {
            setEditing(null)
            form.reset()
            setSaveError('')
            setOpened(true)
          }}
        >
          {t('customerModules.add_contact')}
        </Button>
      </Group>
      {isLoading && !data && (
        <Text c="dimmed" role="status">
          {t('customers.loading')}
        </Text>
      )}
      {error && (
        <Alert color="red">
          <Group>
            <Text>{t('customers.load_error')}</Text>
            <Button variant="default" onClick={() => void refresh()}>
              {t('customers.retry')}
            </Button>
          </Group>
        </Alert>
      )}
      {data && (
        <>
          {data.items.length ? (
            <Box component="ul" className={classes.list} aria-label={t('customerModules.contacts')}>
              {data.items.map((contact) => (
                <li key={contact.id} className={classes.row}>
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
                    <Tooltip label={t('customerModules.edit_contact')}>
                      <ActionIcon
                        aria-label={t('customerModules.edit_contact')}
                        disabled={deleting.has(contact.id)}
                        onClick={() => {
                          setEditing(contact)
                          form.setValues({
                            name: contact.name,
                            position: contact.position ?? '',
                            phones: contact.phones.length ? [...contact.phones] : [''],
                            salutation: contact.salutation ?? '',
                            notes: contact.notes ?? '',
                          })
                          form.clearErrors()
                          setSaveError('')
                          setOpened(true)
                        }}
                      >
                        <Icon path={mdiPencilOutline} size={0.85} />
                      </ActionIcon>
                    </Tooltip>
                    <ActionIconWithConfirm
                      title={t('customerModules.delete_contact')}
                      message={t('customerModules.delete_confirm', { name: contact.name })}
                      iconPath={mdiDeleteOutline}
                      color="red"
                      disabled={deleting.has(contact.id)}
                      onClick={() => remove(contact)}
                    />
                  </Group>
                </li>
              ))}
            </Box>
          ) : (
            <Empty description={t('customerModules.empty_contacts')} />
          )}
          <Group justify="space-between">
            <Text size="sm" c="dimmed">
              {t('customerModules.total', { count: data.total })}
            </Text>
            {data.total > 30 && <Pagination value={page} onChange={setPage} total={Math.ceil(data.total / 30)} />}
          </Group>
        </>
      )}
      <DraggableModal
        title={t(editing ? 'customerModules.edit_contact' : 'customerModules.add_contact')}
        opened={opened}
        onClose={() => {
          if (!saving) setOpened(false)
        }}
        size="lg"
        closeOnClickOutside={!saving}
        closeOnEscape={!saving}
        withCloseButton={!saving}
      >
        <form onSubmit={submit} aria-busy={saving}>
          <Stack inert={saving || undefined}>
            {saveError && (
              <Alert color="red" role="alert">
                {saveError}
              </Alert>
            )}
            <TextInput
              label={t('customerModules.name')}
              required
              maxLength={100}
              data-autofocus
              {...form.getInputProps('name')}
            />
            <Stack gap="xs" role="group" aria-label={t('customerModules.phone')}>
              {form.values.phones.map((_, index) => (
                <Group key={index} align="flex-end" wrap="nowrap">
                  <TextInput
                    required
                    label={t('customerModules.phone_number', { number: index + 1 })}
                    aria-label={t('customerModules.phone_number', { number: index + 1 })}
                    maxLength={40}
                    style={{ flex: 1 }}
                    {...form.getInputProps(`phones.${index}`)}
                  />
                  <Tooltip label={t('customerModules.remove_phone')}>
                    <ActionIcon
                      color="red"
                      className={actionClasses.danger}
                      aria-label={t('customerModules.remove_phone')}
                      disabled={form.values.phones.length === 1}
                      onClick={() => form.removeListItem('phones', index)}
                    >
                      <Icon path={mdiDeleteOutline} size={0.85} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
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
              minRows={3}
              {...form.getInputProps('notes')}
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setOpened(false)}>
                {t('common.modal.cancel')}
              </Button>
              <Button type="submit" loading={saving}>
                {t('customers.save')}
              </Button>
            </Group>
          </Stack>
        </form>
      </DraggableModal>
    </Stack>
  )
}
