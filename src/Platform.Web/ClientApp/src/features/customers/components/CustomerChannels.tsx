import { notifications } from '@mantine/notifications'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR, { useSWRConfig } from 'swr'
import { channelOptionsUrl, type ChannelOption } from '@Features/partners/public/channelOptions'
import { isConflictError, isHttpStatus, isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { AppMultiSelect } from '@Shared/ui/AppSelect'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { RowAction } from '@Shared/ui/RowAction'
import { referencedChannelNames, saveCustomerChannels, type CustomerDetailsData } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'
import { channelChoices, channelLinksChanged } from '../model/customerChannels'
import styles from '../CustomerWorkspace.module.css'

interface CustomerChannelsProps {
  customerId: string
  channels: ChannelOption[]
  requestToken: string
  disabled: boolean
}

export function CustomerChannels(props: CustomerChannelsProps) {
  const { t, i18n } = useTranslation()
  const [opened, setOpened] = useState(false)
  const names = props.channels.map(({ fullName }) => fullName).join(i18n.language.startsWith('zh') ? '、' : ', ')
  return (
    <section className={styles.extension} aria-label={t('customerModules.channels')}>
      <span>{t('customerModules.channels')}</span>
      <span className={names ? undefined : styles.missing}>{names || t('customerModules.no_channels')}</span>
      <RowAction action="edit" label={t('customerModules.edit_channels')} disabled={props.disabled || !props.requestToken}
        onClick={() => setOpened(true)} />
      {opened && <ChannelEditor {...props} onClose={() => setOpened(false)} />}
    </section>
  )
}

function ChannelEditor({ customerId, channels, requestToken, disabled, onClose }: CustomerChannelsProps & { onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const { mutate } = useSWRConfig()
  const [original] = useState(() => new Set(channels.map(({ id }) => id)))
  const [draft, setDraft] = useState(channels)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const writing = useRef(false)
  const url = customerUrl(customerId)
  const revoke = () => {
    void mutate(channelOptionsUrl, undefined, { revalidate: false })
    void mutate<CustomerDetailsData>(url, (current) => current && { ...current, channels: null })
    onClose()
  }
  const options = useSWR(channelOptionsUrl, loadModule<ChannelOption[]>, {
    keepPreviousData: false,
    dedupingInterval: 0,
    shouldRetryOnError: false,
    onError: (reason) => { if (isResourceUnavailable(reason)) revoke() },
  })
  const choices = channelChoices(options.data, draft)
  const dirty = channelLinksChanged(original, draft)
  const conflict = !saving && channelLinksChanged(original, channels)
  const canSave = !disabled && !!requestToken && !!options.data && !choices.invalid && !conflict && dirty

  const save = async () => {
    if (writing.current || !canSave) return
    writing.current = true
    setSaving(true)
    setError('')
    try {
      const saved = await saveCustomerChannels(customerId, draft.map(({ id }) => id), requestToken)
      await mutate<CustomerDetailsData>(url, (current) => current?.channels ? { ...current, channels: saved } : current)
      onClose()
      notifications.show({ message: t('customerModules.saved'), color: 'teal' })
    } catch (reason) {
      if (isResourceUnavailable(reason)) return revoke()
      if (isHttpStatus(reason, 400) || isConflictError(reason)) {
        void options.mutate()
        void mutate(url)
      }
      const names = referencedChannelNames(reason)
      setError(names.length
        ? t('customerModules.channels_in_use', { names: names.join(i18n.language.startsWith('zh') ? '、' : ', ') })
        : t('customers.save_error'))
    } finally {
      writing.current = false
      setSaving(false)
    }
  }

  return (
    <RecordEditor opened title={t('customerModules.edit_channels')} recordParam={['customer', 'tab']}
      onClose={onClose} isDirty={() => dirty} saving={saving} submitDisabled={!canSave}
      error={conflict ? t('customers.changed') : error} onSubmit={(event) => { event.preventDefault(); void save() }}>
      {options.error && (
        <RetryNotice retryLabel={t('customers.retry')} loading={options.isValidating} onRetry={() => void options.mutate()}>
          {t(options.data ? 'channels.refreshError' : 'channels.loadError')}
        </RetryNotice>
      )}
      <AppMultiSelect
        label={t('customerModules.channels')}
        description={t('customerModules.channels_help')}
        placeholder={draft.length ? undefined : t(options.isLoading ? 'channels.loading' : 'customerModules.choose_channels')}
        nothingFoundMessage={t(options.data?.length ? 'channels.noMatch' : 'channels.empty')}
        error={choices.invalid ? t('customerModules.invalid_channels') : undefined}
        searchable clearable openOnFocus={false} data-autofocus
        loading={options.isLoading} disabled={!options.data}
        data={choices.data}
        value={draft.map(({ id }) => id)}
        onChange={(ids) => {
          setDraft(choices.select(ids))
          setError('')
        }}
      />
    </RecordEditor>
  )
}
