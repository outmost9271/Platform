import { Group, Text } from '@mantine/core'
import axios from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR, { useSWRConfig } from 'swr'
import { ContactRecords } from '@Features/customers/public/ContactRecords'
import type { ContactInput } from '@Features/customers/public/contracts'
import { isForbiddenError, isNotFoundError, isUnauthorizedError } from '@Shared/api/httpError'
import { loadModule, moduleMutationOptions } from '@Shared/api/moduleApi'
import { RecordDialog } from '@Shared/ui/BusinessTable'
import { ListFooter } from '@Shared/ui/ListFooter'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import {
  contactsUrl, lastPage, ownsContact, pageSize, updateContactPage, type ContactPage, type Directory, type Partner, type PartnerContact,
} from './partners'

export function PartnerContacts({ kind, partner, onClose, onDenied, onRecheck }: {
  kind: Directory
  partner: Partner
  onClose: () => void
  onDenied: () => void
  onRecheck: () => void
}) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [opened, setOpened] = useState(false)
  const { mutate: updateCache } = useSWRConfig()
  const url = contactsUrl(kind, partner.id)
  const belongs = (contact: PartnerContact) => ownsContact(kind, partner.id, contact)
  const key = `${url}?page=${page}`
  const isContactPage = (cached: unknown) => typeof cached === 'string' && cached.startsWith(`${url}?`)
  const { data: result, error, isValidating, mutate } = useSWR<ContactPage | null>(key, async (address: string) => {
    const data = await loadModule<ContactPage>(address)
    if (data.page !== page || !data.items.every(belongs)) {
      throw new Error('Unexpected partner contact page')
    }
    return data
  }, {
    keepPreviousData: false,
    dedupingInterval: 0,
    shouldRetryOnError: false,
    onError: (reason) => {
      if (isUnauthorizedError(reason) || isForbiddenError(reason)) onDenied()
      else if (isNotFoundError(reason)) {
        // Only the directory can confirm the parent is gone. Drop stale contacts even if its refresh fails.
        setOpened(false)
        void updateCache(isContactPage, null, { revalidate: false })
        onRecheck()
      }
    },
  })
  const end = result && lastPage(result.total)
  if (end && page > end && !opened) setPage(end)
  const data = end && page <= end ? result : undefined
  const failed = !!error || result === null
  const pending = !data && !failed
  const refresh = () => { void mutate() }
  const patch = (change: Parameters<typeof updateContactPage>[1]) => {
    // Do not reuse an unmounted page after row positions or totals have changed.
    void updateCache((cached) => cached !== key && isContactPage(cached), undefined, { revalidate: false })
    void updateCache<ContactPage>(key, (current) => current && updateContactPage(current, change))
  }
  const save = async (input: ContactInput, original: PartnerContact | null) => {
    if (!data?.requestToken || (original && !belongs(original))) throw new Error('Invalid partner contact')
    const config = moduleMutationOptions(data.requestToken)
    try {
      const { data: contact } = original
        ? await axios.put<PartnerContact>(`${url}/${original.id}`, input, config)
        : await axios.post<PartnerContact>(url, input, config)
      if (!belongs(contact) || (original && contact.id !== original.id)) {
        throw new Error('Unexpected saved partner contact')
      }
      patch({ action: original ? 'edit' : 'add', contact })
      if (!original) setPage(lastPage(data.total + 1))
    } catch (reason) {
      if (isUnauthorizedError(reason) || isForbiddenError(reason)) onDenied()
      else if (isNotFoundError(reason)) refresh()
      throw reason
    }
  }
  const remove = async (contact: PartnerContact) => {
    if (!data?.requestToken || !belongs(contact)) throw new Error('Invalid partner contact')
    try {
      await axios.delete(`${url}/${contact.id}`, moduleMutationOptions(data.requestToken))
    } catch (reason) {
      if (isUnauthorizedError(reason) || isForbiddenError(reason)) onDenied()
      else if (isNotFoundError(reason)) patch({ action: 'delete', id: contact.id })
      throw reason
    }
    patch({ action: 'delete', id: contact.id })
  }

  return (
    <ContactRecords inDialog items={data?.items} opened={opened} setOpened={setOpened} writable={!!data?.requestToken}
      onSave={save} onDelete={remove} missingMessage={t(`${kind}.contactMissing`)}
      deleteMessage={(name) => t(`${kind}.deleteContactConfirm`, { name })}>
      {({ add, rows, replaced }) => (
        <RecordDialog title={t(`${kind}.contacts`)} size="min(74rem, 90vw)" onClose={onClose} replaced={replaced}>
          <Group wrap="nowrap" gap="xs">
            <Text fw={600} flex={1} miw={0} style={{ overflowWrap: 'anywhere' }}>{partner.fullName}</Text>
            <RefreshButton label={t('common.button.refresh')} loading={isValidating} onClick={refresh} />
            {add}
          </Group>
          {failed && <RetryNotice appearance={data ? 'quiet' : 'default'} loading={isValidating}
            onRetry={refresh} retryLabel={t('common.button.retry')}>
            {t(data ? `${kind}.refreshError` : `${kind}.contactsLoadError`)}
          </RetryNotice>}
          {pending && <PendingRegion minHeight={160}>{t(`${kind}.contactsLoading`)}</PendingRegion>}
          {rows}
          {(pending || !!data?.total) && <ListFooter px="md" pending={pending} total={data?.total ?? 0}
            pageSize={pageSize} page={page} onPageChange={setPage}>
            {data && t('customerModules.total', { count: data.total })}
          </ListFooter>}
        </RecordDialog>
      )}
    </ContactRecords>
  )
}
