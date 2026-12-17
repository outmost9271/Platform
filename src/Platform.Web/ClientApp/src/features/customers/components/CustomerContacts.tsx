import { Button, Group, Stack, Text, Title } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiAccountMultipleOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { Empty } from '@Shared/ui/Empty'
import { ConfirmRowAction } from '@Shared/ui/ConfirmRowAction'
import { RecordList, RecordListItem } from '@Shared/ui/RecordList'
import { RowAction } from '@Shared/ui/RowAction'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { ContactFields } from './ContactFields'
import { contactErrors, contactPayload, contactValues } from '../model/contactForm'
import { CustomerPageResults } from './CustomerPageResults'
import styles from '../CustomerWorkspace.module.css'
import { csrfOptions, loadContacts, saveContact, type Contact } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'
import { useCustomerCache } from '../hooks/useCustomerCache'
import { customerPageSize, useCustomerPage } from '../hooks/useCustomerPage'

export function PendingContacts() {
  const { t } = useTranslation()
  return (
    <Stack gap="md" component="section" aria-label={t('customerModules.contacts')} aria-busy="true" mih={212}>
      <Group mih="var(--app-toolbar-field-size)">
        <Title order={2}>{t('customerModules.contacts')}</Title>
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
    validate: (values) => contactErrors(values, t),
    // Removing a phone or email can change which earlier entry a duplicate refers to.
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
        const { data: saved } = await saveContact(url, contactPayload(values), requestToken, editing?.id)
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
      <WorkspaceToolbar
        mih="var(--app-toolbar-field-size)"
        actions={!unavailable && (
          <Button
            h="var(--app-toolbar-field-size)"
            leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />}
            disabled={!requestToken || !data}
            onClick={() => open()}
          >
            {t('customerModules.add_contact')}
          </Button>
        )}
      >
        <Group gap="xs">
          <Icon path={mdiAccountMultipleOutline} size={1} aria-hidden />
          <Title order={2}>{t('customerModules.contacts')}</Title>
        </Group>
      </WorkspaceToolbar>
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
                <span>{t('customerModules.contact_methods')}</span>
                <span>{t('customerModules.attitude')}</span>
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
                      <Group gap="xs">
                        {contact.salutation && (
                          <Text size="xs" c="dimmed" role="group" aria-label={t('customerModules.salutation')}>
                            {contact.salutation}
                          </Text>
                        )}
                        {contact.gender && (
                          <Text size="xs" c="dimmed" role="group" aria-label={t('customerModules.gender')}>
                            {t(`customerModules.${contact.gender}`)}
                          </Text>
                        )}
                      </Group>
                    </div>
                    <div>
                      <Text size="sm" role="group" aria-label={t('customerModules.position')}>
                        {contact.position || <span className={styles.missing}>—</span>}
                      </Text>
                      {contact.isEmployed != null && (
                        <Text size="xs" c="dimmed" role="group" aria-label={t('customerModules.is_employed')}>
                          {t(contact.isEmployed ? 'customerModules.employed' : 'customerModules.not_employed')}
                        </Text>
                      )}
                    </div>
                    <Stack gap={4}>
                      <div role="group" aria-label={t('customerModules.phone')}>
                        {contact.phones.length ? contact.phones.map((phone) => (
                          <Text key={phone} size="sm" dir="ltr" className={styles.phone}>{phone}</Text>
                        )) : <Text size="sm" c="orange">{t('customerModules.missing_phone')}</Text>}
                      </div>
                      {!!contact.emails?.length && (
                        <div role="group" aria-label={t('customerModules.email')}>
                          {contact.emails.map((email) => <Text key={email} size="sm" dir="ltr">{email}</Text>)}
                        </div>
                      )}
                    </Stack>
                    <Text size="sm" role="group" aria-label={t('customerModules.attitude')} className={styles.notes}>
                      {contact.attitude || <span className={styles.missing}>—</span>}
                    </Text>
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
        isDirty={() => form.isDirty() || form.isDirty('phones') || form.isDirty('emails')}
        onClose={() => setOpened(false)}
        onSubmit={(event) => {
          revalidate.current = true
          submit(event)
        }}
      >
        <ContactFields form={form} />
      </RecordEditor>
    </Stack>
  )
}
