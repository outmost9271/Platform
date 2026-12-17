import { Badge, Button, Stack, Text } from '@mantine/core'
import { useForm } from '@mantine/form'
import { useModals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { mdiAccountMultipleOutline, mdiEmailOutline, mdiPhoneOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CustomerPanelActions } from './CustomerPanelActions'
import { Empty } from '@Shared/ui/Empty'
import { RecordDialog, useRecordSelection } from '@Shared/ui/BusinessTable'
import { RecordButton, RecordList } from '@Shared/ui/RecordList'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { RowAction } from '@Shared/ui/RowAction'
import { ContactFields } from './ContactFields'
import { contactErrors, contactPayload, contactValues } from '../model/contactForm'
import { CustomerDeleteAction, CustomerPageResults } from './CustomerPageResults'
import styles from '../CustomerWorkspace.module.css'
import { csrfOptions, loadContacts, saveContact, type Contact } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'
import { useContactCache, useCustomerCache } from '../hooks/useCustomerCache'
import { customerPageSize, useCustomerPage, useCustomerPanelPage } from '../hooks/useCustomerPage'

function ContactValues({ values, phone = false }: { values: string[]; phone?: boolean }) {
  const { t } = useTranslation()
  if (!values?.length) {
    return phone ? <Text component="span" size="sm" c="orange">{t('customerModules.missing_phone')}</Text> : '—'
  }
  return (
    <span className={styles.values}>
      {values.map((value) => (
        <span key={value} dir="ltr" className={phone ? styles.phone : undefined}>{value}</span>
      ))}
    </span>
  )
}

export function PendingContacts() {
  const { t } = useTranslation()
  return (
    <section aria-label={t('customerModules.contacts')} aria-busy="true" className={styles.emptyContacts} />
  )
}

export function CustomerContacts({ customerId, requestToken, onTotalChange }: {
  customerId: string; requestToken: string; onTotalChange: (total: number) => void
}) {
  const { t } = useTranslation()
  const { filters, page, setPage, refreshCounts } = useCustomerPanelPage(customerId, 'contacts')
  const url = `${customerUrl(customerId)}/contacts`
  const [opened, setOpened] = useState(false)
  const updateCache = useCustomerCache()
  const updateContact = useContactCache(customerId)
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
    filters,
    page,
    setPage,
    opened,
    onPageLoaded: ({ total }) => {
      if (filters) return
      onTotalChange(total)
      void updateCache(customerId, { contactCount: total })
    },
  })
  const { selected, select, close } = useRecordSelection(data?.items)
  const { modals } = useModals()
  const [editing, setEditing] = useState<Contact | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const pending = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const busy = !!selected && deleting.has(selected.id)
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
      refreshCounts()
      notifications.show({ message: t('customerModules.contact_deleted'), color: 'teal' })
    } catch (error) {
      const status = axios.isAxiosError(error) && error.response?.status
      if (status === 404) {
        await removeFromCache(contact.id)
        refreshCounts()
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
          await updateContact(editing, saved)
        } else {
          refreshCounts()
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
      <CustomerPanelActions>
        {!unavailable && (
          <Button
            h="var(--app-toolbar-field-size)"
            leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />}
            disabled={!requestToken || !data}
            onClick={() => open()}
          >
            {t('customerModules.add_contact')}
          </Button>
        )}
      </CustomerPanelActions>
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
              </div>
              <RecordList variant="clickable" aria-label={t('customerModules.contacts')}>
                {data.items.map((contact) => (
                  <li key={contact.id}>
                    <RecordButton
                      className={styles.contacts}
                      aria-label={contact.name}
                      aria-description={[contact.position, contact.phones[0]].filter(Boolean).join(' · ')}
                      onClick={() => { setEditing(null); select(contact.id) }}
                    >
                      <span className={styles.contactSummary}>
                        <span data-record-title>{contact.name}</span>
                        {(contact.salutation || contact.gender) && (
                          <Text component="span" display="block" size="xs" c="dimmed">
                            {[contact.salutation, contact.gender && t(`customerModules.${contact.gender}`)]
                              .filter(Boolean).join(' · ')}
                          </Text>
                        )}
                      </span>
                      <span className={styles.contactSummary}>
                        {contact.position || <span className={styles.missing}>—</span>}
                        {contact.isEmployed != null && (
                          <Badge component="span" className={styles.statusBadge} radius="sm" variant="outline"
                            color={contact.isEmployed ? 'teal' : 'gray'}>
                            {t(contact.isEmployed ? 'customerModules.employed' : 'customerModules.not_employed')}
                          </Badge>
                        )}
                      </span>
                      <span className={styles.methods}>
                        <Icon path={mdiPhoneOutline} size={0.7} aria-hidden />
                        <ContactValues values={contact.phones} phone />
                        {!!contact.emails?.length && <>
                          <Icon path={mdiEmailOutline} size={0.7} aria-hidden />
                          <ContactValues values={contact.emails} />
                        </>}
                      </span>
                      <span className={styles.notes}>{contact.attitude || <span className={styles.missing}>—</span>}</span>
                      <span className={styles.notes}>{contact.notes || <span className={styles.missing}>—</span>}</span>
                    </RecordButton>
                  </li>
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
      {selected && (
        <RecordDialog
          key={selected.id}
          title={selected.name}
          onClose={close}
          replaced={opened}
          paused={modals.length > 0}
          busy={busy}
          fields={[
            { label: t('customerModules.salutation'), value: selected.salutation || '—' },
            { label: t('customerModules.gender'), value: selected.gender ? t(`customerModules.${selected.gender}`) : '—' },
            { label: t('customerModules.position'), value: selected.position || '—' },
            {
              label: t('customerModules.is_employed'),
              value: selected.isEmployed == null
                ? '—'
                : t(selected.isEmployed ? 'customerModules.yes' : 'customerModules.no'),
            },
            { label: t('customerModules.phone'), value: <ContactValues values={selected.phones} phone /> },
            { label: t('customerModules.email'), value: <ContactValues values={selected.emails} /> },
            { label: t('customerModules.attitude'), value: <span className={styles.notes}>{selected.attitude || '—'}</span> },
            { label: t('customerModules.notes'), value: <span className={styles.notes}>{selected.notes || '—'}</span> },
          ]}
          actions={<>
            <RowAction action="edit" label={t('customerModules.edit_contact')} disabled={busy || !requestToken}
              returnTarget={editing?.id === selected.id} onClick={() => open(selected)} />
            <CustomerDeleteAction contact name={selected.name} disabled={busy || !requestToken} onDelete={() => remove(selected)} />
          </>}
        />
      )}
      {(!editing || opened) && (
        <RecordEditor
          recordParam={['customer', 'tab', 'drill', 'from', 'to', 'employment']}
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
      )}
    </Stack>
  )
}
