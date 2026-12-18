import { Stack } from '@mantine/core'
import axios from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isNotFoundError } from '@Shared/api/httpError'
import { CustomerPanelActions } from './CustomerPanelActions'
import { CustomerPageResults } from './CustomerPageResults'
import styles from '../CustomerWorkspace.module.css'
import { csrfOptions, loadContacts, saveContact, type Contact, type ContactInput } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'
import { useContactCache, useCustomerCache } from '../hooks/useCustomerCache'
import { customerPageSize, useCustomerPage, useCustomerPanelPage } from '../hooks/useCustomerPage'
import { ContactRecords } from '../public/ContactRecords'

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
  if (unavailable && opened) setOpened(false)
  const remove = async (contact: Contact) => {
    try {
      await axios.delete(`${url}/${contact.id}`, csrfOptions(requestToken))
    } catch (error) {
      if (!isNotFoundError(error)) throw error
      await removeFromCache(contact.id)
      refreshCounts()
      throw error
    }
    await removeFromCache(contact.id)
    refreshCounts()
  }
  const save = async (input: ContactInput, editing: Contact | null) => {
    const { data: saved } = await saveContact(url, input, requestToken, editing?.id)
    if (editing) return updateContact(editing, saved)
    refreshCounts()
    // Contacts are ordered oldest first, so a new contact belongs on the last page.
    const last = Math.ceil(((data?.total ?? 0) + 1) / customerPageSize)
    if (last === page) void mutate().catch(() => {})
    else setPage(last)
  }
  return (
    <ContactRecords items={data?.items.filter((item) => item.customerId === customerId)}
      opened={opened} setOpened={setOpened} unavailable={unavailable} writable={!!requestToken}
      recordParam={['customer', 'tab', 'drill', 'from', 'to', 'employment']}
      onSave={save} onDelete={remove} missingMessage={t('customerModules.missing')}
      deleteMessage={(name) => t('customerModules.delete_confirm', { name })}>
      {({ add, rows }) => (
        <Stack gap="md" component="section" aria-label={t('customerModules.contacts')}>
          <CustomerPanelActions>{add}</CustomerPanelActions>
          {notice}
          <CustomerPageResults contacts page={page} setPage={setPage} total={data?.total}
            pending={phase === 'pending'} validating={isValidating}>
            {rows}
          </CustomerPageResults>
        </Stack>
      )}
    </ContactRecords>
  )
}
