import { Badge, Button, Text } from '@mantine/core'
import { useForm } from '@mantine/form'
import { useModals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { mdiAccountMultipleOutline, mdiEmailOutline, mdiPhoneOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { isConflictError, isNotFoundError } from '@Shared/api/httpError'
import { Empty } from '@Shared/ui/Empty'
import { RecordDialog, useRecordSelection } from '@Shared/ui/BusinessTable'
import { RecordButton, RecordList } from '@Shared/ui/RecordList'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { RowAction } from '@Shared/ui/RowAction'
import { ContactFields } from '../components/ContactFields'
import { contactErrors, contactPayload, contactValues } from '../model/contactForm'
import { CustomerDeleteAction } from '../components/CustomerPageResults'
import styles from '../CustomerWorkspace.module.css'
import type { ContactInput, ContactRecord } from './contracts'

function ContactValues({ values, phone = false }: { values: string[]; phone?: boolean }) {
  if (!values.length) return '—'
  return (
    <span className={styles.values}>
      {values.map((value) => (
        <span key={value} dir="ltr" className={phone ? styles.phone : undefined}>{value}</span>
      ))}
    </span>
  )
}

/** The owning directory controls the data, permissions, pagination and cache. */
export function ContactRecords<T extends ContactRecord>({
  items, opened, setOpened, unavailable, writable, recordParam, onSave, onDelete, children,
  deleteMessage, missingMessage, inDialog = false,
}: {
  items?: T[]
  opened: boolean
  setOpened: (opened: boolean) => void
  unavailable?: boolean
  writable: boolean
  recordParam?: string | readonly string[]
  onSave: (input: ContactInput, original: T | null) => Promise<void>
  onDelete: (contact: T) => Promise<void>
  deleteMessage: (name: string) => string
  missingMessage: string
  inDialog?: boolean
  children: (parts: { add: ReactNode; rows: ReactNode; replaced: boolean }) => ReactNode
}) {
  const { t } = useTranslation()
  const { selected, select, close } = useRecordSelection(items)
  const { modals } = useModals()
  const [returnId, setReturnId] = useState<string>()
  const returnToRow = inDialog && items?.some((item) => item.id === returnId)
  const [editing, setEditing] = useState<T | null>(null)
  const [saving, setSaving] = useState(false)
  const writing = useRef(false)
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
  const open = (contact?: T) => {
    revalidate.current = false
    form.setInitialValues(contactValues(contact))
    form.reset()
    setEditing(contact ?? null)
    if (!contact) setReturnId(undefined)
    setSaveError('')
    setOpened(true)
  }
  const remove = async (contact: T) => {
    if (!writable || pending.current.has(contact.id)) return
    pending.current.add(contact.id)
    setDeleting(new Set(pending.current))
    try {
      await onDelete(contact)
      notifications.show({ message: t('customerModules.contact_deleted'), color: 'teal' })
    } catch (error) {
      if (isNotFoundError(error)) {
        notifications.show({ message: missingMessage, color: 'orange' })
      } else {
        notifications.show({
          message: t(isConflictError(error) ? 'serviceTickets.referenced' : 'customerModules.delete_error'),
          color: 'red',
        })
      }
    } finally {
      pending.current.delete(contact.id)
      setDeleting(new Set(pending.current))
    }
  }
  const save = async (values: ContactInput) => {
    if (!opened || writing.current || unavailable || !writable) return
    if (editing) {
      const latest = items?.find((item) => item.id === editing.id)
      if (!latest || JSON.stringify(contactValues(latest)) !== JSON.stringify(form.getInitialValues())) {
        return setSaveError(t('customers.changed'))
      }
    }
    writing.current = true
    setSaving(true)
    setSaveError('')
    try {
      await onSave(contactPayload(values), editing)
      setOpened(false)
      notifications.show({ message: t('customerModules.saved'), color: 'teal' })
    } catch (error) {
      setSaveError(isNotFoundError(error) ? missingMessage : t('customers.save_error'))
    } finally {
      writing.current = false
      setSaving(false)
    }
  }
  return (
    <>
      {children({
        replaced: opened || !!selected,
        add: !unavailable && (
          <Button
            h="var(--app-toolbar-field-size)"
            leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />}
            data-autofocus={(inDialog && !returnToRow) || undefined}
            aria-haspopup="dialog"
            disabled={!writable || !items}
            onClick={() => open()}
          >
            {t('customerModules.add_contact')}
          </Button>
        ),
        rows: items && (items.length ? (
            <>
              <div className={`${styles.columns} ${styles.contacts}`} aria-hidden="true">
                <span>{t('customerModules.name')}</span>
                <span>{t('customerModules.position')}</span>
                <span>{t('customerModules.contact_methods')}</span>
                <span>{t('customerModules.attitude')}</span>
                <span>{t('customerModules.notes')}</span>
              </div>
              <RecordList variant="clickable" aria-label={t('customerModules.contacts')}>
                {items.map((contact) => (
                  <li key={contact.id}>
                    <RecordButton
                      className={styles.contacts}
                      aria-label={contact.name}
                      aria-description={[contact.position, contact.phones[0] ?? contact.emails[0]].filter(Boolean).join(' · ')}
                      data-autofocus={(returnToRow && contact.id === returnId) || undefined}
                      onClick={() => { setEditing(null); setReturnId(contact.id); select(contact.id) }}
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
                          <Badge component="span" className={styles.statusBadge} variant="light"
                            color={contact.isEmployed ? 'teal' : 'gray'}>
                            {t(contact.isEmployed ? 'customerModules.employed' : 'customerModules.not_employed')}
                          </Badge>
                        )}
                      </span>
                      <span className={styles.methods}>
                        {!contact.phones.length && !contact.emails.length && <span className={styles.missing}>—</span>}
                        {!!contact.phones.length && <>
                          <Icon path={mdiPhoneOutline} size={0.7} aria-hidden />
                          <ContactValues values={contact.phones} phone />
                        </>}
                        {!!contact.emails.length && <>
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
          )),
      })}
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
            <RowAction action="edit" label={t('customerModules.edit_contact')} disabled={busy || !writable}
              returnTarget={editing?.id === selected.id} onClick={() => open(selected)} />
            <CustomerDeleteAction contactMessage={deleteMessage(selected.name)} name={selected.name} disabled={busy || !writable}
              onDelete={() => remove(selected)} />
          </>}
        />
      )}
      {((!inDialog && !editing) || opened) && (
        <RecordEditor
          recordParam={recordParam}
          title={t(editing ? 'customerModules.edit_contact' : 'customerModules.add_contact')}
          opened={opened}
          unavailable={unavailable}
          submitDisabled={!writable}
          saving={saving}
          error={saveError}
          isDirty={() => form.isDirty() || form.isDirty('phones') || form.isDirty('emails')}
          onClose={() => setOpened(false)}
          onSubmit={(event) => {
            if (writing.current) return event.preventDefault()
            revalidate.current = true
            const editor = event.currentTarget
            form.onSubmit(save, () => {
              requestAnimationFrame(() => {
                const field = editor.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
                field?.focus({ preventScroll: true })
                field?.scrollIntoView({ block: 'center' })
              })
            })(event)
          }}
        >
          <ContactFields form={form} />
        </RecordEditor>
      )}
    </>
  )
}
