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
  channelContactsUrl, lastPage, pageSize, updateContactPage, type Channel, type ChannelContact, type ChannelContactPage,
} from './channels'

export function ChannelContacts({ channel, onClose, onDenied, onRecheck }: {
  channel: Channel
  onClose: () => void
  onDenied: () => void
  onRecheck: () => void
}) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [opened, setOpened] = useState(false)
  const { mutate: updateCache } = useSWRConfig()
  const url = channelContactsUrl(channel.id)
  const key = `${url}?page=${page}`
  const isContactPage = (cached: unknown) => typeof cached === 'string' && cached.startsWith(`${url}?`)
  const { data: result, error, isValidating, mutate } = useSWR<ChannelContactPage | null>(key, async (address: string) => {
    const data = await loadModule<ChannelContactPage>(address)
    if (data.page !== page || data.items.some((contact) => contact.channelId !== channel.id)) {
      throw new Error('Unexpected channel contact page')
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
    void updateCache<ChannelContactPage>(key, (current) => current && updateContactPage(current, change))
  }
  const save = async (input: ContactInput, original: ChannelContact | null) => {
    if (!data?.requestToken) throw new Error('Missing channel contact token')
    const config = moduleMutationOptions(data.requestToken)
    try {
      const { data: contact } = original
        ? await axios.put<ChannelContact>(`${url}/${original.id}`, input, config)
        : await axios.post<ChannelContact>(url, input, config)
      if (contact.channelId !== channel.id || (original && contact.id !== original.id)) {
        throw new Error('Unexpected saved channel contact')
      }
      patch({ action: original ? 'edit' : 'add', contact })
      if (!original) setPage(lastPage(data.total + 1))
    } catch (reason) {
      if (isUnauthorizedError(reason) || isForbiddenError(reason)) onDenied()
      else if (isNotFoundError(reason)) refresh()
      throw reason
    }
  }
  const remove = async (contact: ChannelContact) => {
    if (!data?.requestToken || contact.channelId !== channel.id) throw new Error('Invalid channel contact')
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
      recordParam="channelId" onSave={save} onDelete={remove} missingMessage={t('channels.contactMissing')}
      deleteMessage={(name) => t('channels.deleteContactConfirm', { name })}>
      {({ add, rows, replaced }) => (
        <RecordDialog title={t('channels.contacts')} size="min(74rem, 90vw)" onClose={onClose} replaced={replaced}>
          <Group wrap="nowrap" gap="xs">
            <Text fw={600} flex={1} miw={0} style={{ overflowWrap: 'anywhere' }}>{channel.fullName}</Text>
            <RefreshButton label={t('common.button.refresh')} loading={isValidating} onClick={refresh} />
            {add}
          </Group>
          {failed && <RetryNotice appearance={data ? 'quiet' : 'default'} loading={isValidating}
            onRetry={refresh} retryLabel={t('common.button.retry')}>
            {t(data ? 'channels.refreshError' : 'channels.contactsLoadError')}
          </RetryNotice>}
          {pending && <PendingRegion minHeight={160}>{t('channels.contactsLoading')}</PendingRegion>}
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
