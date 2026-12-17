import { Alert, Button, Loader, PasswordInput, Stack, Text, TextInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import dayjs from 'dayjs'
import { FC, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { usePasswordConfig } from './AccountView'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RecordDialog } from '@Shared/ui/BusinessTable'
import { RecordButton, RecordList } from '@Shared/ui/RecordList'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { encryptApiData } from '@Shared/api/Crypto'
import { passkeyHeaders, registerPasskey, showPasskeyError, supportsPasskeys } from '../api/Passkey'
import api, { PasskeyModel } from '@Api'

export const PasskeyModal: FC<{ opened: boolean; onClose: () => void; userId?: string }> = ({
  opened,
  onClose,
  userId,
}) => {
  if (!opened || !userId) return null

  return <PasskeyManager key={userId} userId={userId} onClose={onClose} />
}

const PasskeyManager: FC<{ userId: string; onClose: () => void }> = ({ userId, onClose }) => {
  const { t } = useTranslation()
  const { config, loading, notice } = usePasswordConfig()
  // Use the stable cache above Activity. The key is memory-only and scoped to this account.
  const { data: passkeys, error, isValidating, mutate } = useSWR(
    `/api/passkey#${userId}`,
    async () => {
      const { data } = await api.passkey.passkeyList()
      if (!Array.isArray(data)) throw new Error('Invalid passkey list')
      return data
    },
    { revalidateOnFocus: false, keepPreviousData: false, refreshInterval: 0, dedupingInterval: 0, shouldRetryOnError: false }
  )
  const [selected, setSelected] = useState<string>()
  const current = !error && passkeys?.find(({ credentialId }) => credentialId === selected)
  const [editing, setEditing] = useState<PasskeyModel | 'new' | null>(null)
  const [removing, setRemoving] = useState<PasskeyModel | null>(null)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const operation = useRef<AbortController | null>(null)

  useEffect(() => () => {
    operation.current?.abort()
    void mutate(undefined, { revalidate: false })
  }, [mutate])

  const resetEditor = () => {
    setEditing(null)
    setRemoving(null)
    setPassword('')
    setName('')
  }

  const cancel = () => {
    if (operation.current) {
      operation.current.abort()
      // A cancelled write may have reached the server already.
      void mutate(undefined, { revalidate: true })
    }
    resetEditor()
  }

  const save = async () => {
    if (operation.current || (!removing && (!editing || !name.trim()))) return
    if (editing === 'new' && (!config || !password)) return
    const controller = new AbortController()
    operation.current = controller
    const { signal } = controller
    setBusy(true)
    try {
      if (removing) {
        await api.passkey.passkeyRemove(removing.credentialId, { headers: await passkeyHeaders(signal), signal })
      } else if (editing === 'new' && config) {
        await registerPasskey(name.trim(), await encryptApiData(t, password, config.apiPublicKey), signal)
      } else if (editing && editing !== 'new') {
        await api.passkey.passkeyRename(
          editing.credentialId,
          { name: name.trim() },
          { headers: await passkeyHeaders(signal), signal }
        )
      }
    } catch (err) {
      if (!signal.aborted) showPasskeyError(err, t)
      return
    } finally {
      operation.current = null
      setBusy(false)
    }
    if (signal.aborted) return
    showNotification({ color: 'teal', message: t(removing ? 'account.passkey.removed' : 'account.passkey.saved') })
    // Invalidate before showing the list: a failed read must not resurrect a
    // removed credential or its previous name. Retrying only repeats the GET.
    void mutate(undefined, { revalidate: true })
    resetEditor()
  }

  const title = editing
    ? t(editing === 'new' ? 'account.passkey.add' : 'account.passkey.rename')
    : t(removing ? 'account.passkey.remove' : 'account.passkey.title')

  return (
    <DraggableModal
      appearance={editing ? 'form' : 'compact'}
      opened
      onClose={editing || removing ? cancel : onClose}
      trapFocus={!current} closeOnEscape={!current} closeOnClickOutside={!current}
      attributes={{ content: { inert: !!current || undefined } }}
      title={title}
      size={editing || removing ? 'md' : 'lg'}
    >
      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <Stack>
            <TextInput
              required
              maxLength={100}
              label={t('account.passkey.name')}
              value={name}
              readOnly={busy}
              onChange={(event) => setName(event.currentTarget.value)}
            />
            {editing === 'new' && (
              <PasswordInput
                required
                autoComplete="current-password"
                label={t('account.label.password')}
                description={t('account.passkey.confirm_password')}
                value={password}
                readOnly={busy}
                onChange={(event) => setPassword(event.currentTarget.value)}
              />
            )}
            {editing === 'new' && notice}
            <FormActions onCancel={cancel} cancelLabel={t('common.modal.cancel')}
              submitLabel={t('common.modal.confirm')} saving={busy || (editing === 'new' && loading)}
              submitDisabled={busy || !name.trim() || (editing === 'new' && (!password || !config))} />
          </Stack>
        </form>
      ) : removing ? (
        <Stack>
          <Text>{t('account.passkey.remove_confirm', { name: removing.name || t('account.passkey.unnamed') })}</Text>
          <FormActions onCancel={cancel} cancelLabel={t('common.modal.cancel')}
            submitLabel={t('account.passkey.remove')} submitColor="red" saving={busy} onSubmitClick={save} />
        </Stack>
      ) : (
        <Stack inert={busy} aria-busy={busy || undefined}>
          <Text size="sm" c="dimmed">
            {t('account.passkey.description')}
          </Text>
          {!supportsPasskeys() && <Alert color="yellow">{t('account.passkey.unsupported')}</Alert>}
          {error ? (
            <RetryNotice loading={isValidating} retryLabel={t('common.button.retry')} onRetry={() => void mutate()}>
              {t('account.passkey.load_failed')}
            </RetryNotice>
          ) : !passkeys && (
            <PendingRegion minHeight={40}><Loader mx="auto" /></PendingRegion>
          )}
          {!error && !!passkeys?.length && <RecordList variant="clickable" aria-label={t('account.passkey.title')}>
            {passkeys.map((passkey) => <li key={passkey.credentialId}>
              <RecordButton onClick={() => setSelected(passkey.credentialId)}>
                <span>
                  <span data-record-title>{passkey.name || t('account.passkey.unnamed')}</span>
                  <Text span display="block" size="xs" c="dimmed">
                    {t('account.passkey.created', { date: dayjs(passkey.createdAt).format('LLL') })}
                  </Text>
                </span>
              </RecordButton>
            </li>)}
          </RecordList>}
          {current && <RecordDialog title={current.name || t('account.passkey.unnamed')} size="md"
            onClose={() => setSelected(undefined)} actions={<>
              <Button variant="subtle" color="red" onClick={() => {
                setSelected(undefined)
                setRemoving(current)
              }}>{t('account.passkey.remove')}</Button>
              <Button onClick={() => {
                setSelected(undefined)
                setName(current.name ?? '')
                setEditing(current)
              }}>{t('account.passkey.rename')}</Button>
            </>}>
            <Text size="sm">{t('account.passkey.created', { date: dayjs(current.createdAt).format('LLL') })}</Text>
          </RecordDialog>}
          <Button
            disabled={!supportsPasskeys() || !!error || !passkeys || passkeys.length >= 10}
            onClick={() => {
              setName('')
              setPassword('')
              setEditing('new')
            }}
          >
            {t('account.passkey.add')}
          </Button>
          {!error && passkeys && passkeys.length >= 10 && (
            <Text size="sm" c="dimmed">
              {t('account.passkey.limit')}
            </Text>
          )}
        </Stack>
      )}
    </DraggableModal>
  )
}
