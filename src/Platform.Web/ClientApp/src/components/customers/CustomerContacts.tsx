import { Button, Group, SimpleGrid, Stack, Text, Textarea, TextInput, Title } from '@mantine/core'
import { useForm, type FormErrors } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiAccountMultipleOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty } from '@Components/Empty'
import { ConfirmRowAction } from '@Components/ui/ConfirmRowAction'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { RowAction } from '@Components/ui/RowAction'
import { RecordEditor } from '@Components/ui/RecordEditor'
import { CustomerPageResults } from './CustomerPageResults'
import styles from './CustomerWorkspace.module.css'
import { csrfOptions, loadContacts, saveContact, type Contact } from './customerModulesApi'
import { customerUrl } from './customersApi'
import { useCustomerCache } from './useCustomerCache'
import { customerPageSize, useCustomerPage } from './useCustomerPage'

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
  const updateCache = useCustomerCache()
  const {
    result: data,
    notice,
    mutate,
    unavailable,
    phase,
    isValidating,
    removeFromCache,
  } = useCustomerPage(url, loadContacts, {
    customerId,
    page,
    setPage,
    opened,
    onPageLoaded: ({ total }) => void updateCache(customerId, { contactCount: total }),
  })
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
  const submit = form.onSubmit(
    async (values) => {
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
          await mutate(
            (current) =>
              current && {
                ...current,
                items: current.items.map((item) =>
                  item.id === saved.id && saved.customerId === customerId ? saved : item
                ),
              }
          )
        } else {
          // Contacts are ordered oldest first, so a new contact belongs on the last page.
          const last = Math.ceil(((data?.total ?? 0) + 1) / customerPageSize)
          if (last === page) void mutate().catch(() => {})
          else setPage(last)
        }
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
    },
    (_errors, _values, event) => {
      const editor = event?.currentTarget
      requestAnimationFrame(() => {
        const field = editor?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
        field?.focus({ preventScroll: true })
        field?.scrollIntoView({ block: 'center' })
      })
    }
  )
  return (
    <Stack gap="md" component="section" aria-label={t('customerModules.contacts')}>
      <Group justify="space-between">
        <Group gap="xs">
          <Icon path={mdiAccountMultipleOutline} size={1} aria-hidden />
          <Title order={3}>{t('customerModules.contacts')}</Title>
        </Group>
        {!unavailable && (
          <Button
            leftSection={<Icon path={mdiPlus} size={0.8} />}
            disabled={!requestToken || !data}
            onClick={() => open()}
          >
            {t('customerModules.add_contact')}
          </Button>
        )}
      </Group>
      {notice}
      <CustomerPageResults
        contacts
        page={page}
        setPage={setPage}
        total={data?.total}
        pending={phase === 'pending'}
        validating={isValidating}
      >
        {data &&
          (data.items.length ? (
            <>
              <div className={`${styles.columns} ${styles.contacts}`} aria-hidden="true">
                <span>{t('customerModules.name')}</span>
                <span>{t('customerModules.position')}</span>
                <span>{t('customerModules.phone')}</span>
                <span>{t('customerModules.notes')}</span>
                <span>{t('common.label.actions')}</span>
              </div>
              <RecordList aria-label={t('customerModules.contacts')}>
                {data.items.map((contact) => (
                  <RecordListItem
                    key={contact.id}
                    className={`${styles.row} ${styles.contacts}`}
                    actions={
                      <Group gap={4} wrap="nowrap" aria-busy={deleting.has(contact.id)}>
                        <RowAction
                          action="edit"
                          label={t('customerModules.edit_contact')}
                          disabled={deleting.has(contact.id)}
                          onClick={() => open(contact)}
                        />
                        <ConfirmRowAction
                          action="delete"
                          label={t('customerModules.delete_contact')}
                          message={t('customerModules.delete_confirm', { name: contact.name })}
                          disabled={deleting.has(contact.id)}
                          onConfirm={() => remove(contact)}
                        />
                      </Group>
                    }
                  >
                    <div>
                      <Text fw={600} size="sm">
                        {contact.name}
                      </Text>
                      {contact.salutation && (
                        <Text size="xs" c="dimmed" role="group" aria-label={t('customerModules.salutation')}>
                          {contact.salutation}
                        </Text>
                      )}
                    </div>
                    <Text size="sm" role="group" aria-label={t('customerModules.position')}>
                      {contact.position || <span className={styles.missing}>—</span>}
                    </Text>
                    <div role="group" aria-label={t('customerModules.phone')}>
                      {contact.phones.length ? (
                        contact.phones.map((phone, index) => (
                          <Text key={index} size="sm" dir="ltr" className={styles.phone}>
                            {phone}
                          </Text>
                        ))
                      ) : (
                        <Text size="sm" c="orange">
                          {t('customerModules.missing_phone')}
                        </Text>
                      )}
                    </div>
                    <Text size="sm" role="group" aria-label={t('customerModules.notes')} className={styles.notes}>
                      {contact.notes || <span className={styles.missing}>—</span>}
                    </Text>
                  </RecordListItem>
                ))}
              </RecordList>
            </>
          ) : (
            <Empty
              appearance="compact"
              className={styles.emptyContacts}
              mdiPath={mdiAccountMultipleOutline}
              iconSize={1.6}
              title={t('customerModules.empty_contacts')}
              description={t('customerModules.contact_hint')}
            />
          ))}
      </CustomerPageResults>
      <RecordEditor
        recordParam="customer"
        title={t(editing ? 'customerModules.edit_contact' : 'customerModules.add_contact')}
        opened={opened}
        unavailable={unavailable}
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
          <SimpleGrid cols={form.values.phones.length > 1 ? 2 : 1} spacing="md" verticalSpacing="xs">
            {form.values.phones.map((_, index) => (
              <TextInput
                key={index}
                type="tel"
                required
                label={t('customerModules.phone_number', { number: index + 1 })}
                aria-label={t('customerModules.phone_number', { number: index + 1 })}
                maxLength={40}
                rightSectionWidth={40}
                rightSection={
                  <RowAction
                    action="delete"
                    label={t('customerModules.remove_phone')}
                    disabled={form.values.phones.length === 1}
                    onClick={() => form.removeListItem('phones', index)}
                  />
                }
                {...form.getInputProps(`phones.${index}`)}
              />
            ))}
          </SimpleGrid>
          {form.errors.phones && (
            <Text c="red" size="sm" role="alert">
              {form.errors.phones}
            </Text>
          )}
          <Button
            variant="subtle"
            leftSection={<Icon path={mdiPlus} size={0.8} />}
            disabled={form.values.phones.length >= maxPhones}
            onClick={(event) => {
              const button = event.currentTarget
              const index = form.values.phones.length
              form.insertListItem('phones', '')
              requestAnimationFrame(() => {
                form.getInputNode(`phones.${index}`)?.focus({ preventScroll: true })
                // Leave room for another number above the sticky action bar on short screens.
                button.scrollIntoView({ block: 'nearest' })
              })
            }}
            style={{ alignSelf: 'flex-start', scrollMarginBlockEnd: '5rem' }}
          >
            {t('customerModules.add_phone')}
          </Button>
        </Stack>
        <SimpleGrid cols={2} spacing="md">
          <TextInput
            label={t('customerModules.salutation')}
            placeholder={t('customerModules.salutation_placeholder')}
            maxLength={100}
            {...form.getInputProps('salutation')}
          />
          <TextInput label={t('customerModules.position')} maxLength={100} {...form.getInputProps('position')} />
        </SimpleGrid>
        <Textarea
          label={t('customerModules.notes')}
          maxLength={1000}
          rows={3}
          resize="vertical"
          {...form.getInputProps('notes')}
        />
      </RecordEditor>
    </Stack>
  )
}
