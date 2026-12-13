import { Alert, Button, Group, Loader, PasswordInput, Stack, Text, TextInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import dayjs from 'dayjs'
import { FC, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { DraggableModal } from '@Components/DraggableModal'
import { FormActions } from '@Components/ui/FormActions'
import { encryptApiData } from '@Utils/Crypto'
import { passkeyHeaders, registerPasskey, showPasskeyError, supportsPasskeys } from '@Utils/Passkey'
import { useConfig } from '@Hooks/useConfig'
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
  const { config } = useConfig()
  // Use the stable cache above Activity. The key is memory-only and scoped to this account.
  const { data: passkeys, error, isLoading, mutate } = useSWR(
    `/api/passkey#${userId}`,
    async () => (await api.passkey.passkeyList()).data,
    { revalidateOnFocus: false, keepPreviousData: false, refreshInterval: 0, dedupingInterval: 0 }
  )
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

  const closeEditor = () => {
    operation.current?.abort()
    setEditing(null)
    setPassword('')
    setName('')
  }

  const closeConfirmation = () => {
    operation.current?.abort()
    setRemoving(null)
  }

  const save = async () => {
    if (busy || !editing || !name.trim()) return
    setBusy(true)
    const controller = new AbortController()
    operation.current = controller
    try {
      if (editing === 'new') {
        await registerPasskey(name.trim(), await encryptApiData(t, password, config.apiPublicKey), controller.signal)
      } else {
        await api.passkey.passkeyRename(
          editing.credentialId,
          { name: name.trim() },
          { headers: await passkeyHeaders(controller.signal), signal: controller.signal }
        )
      }
      showNotification({ color: 'teal', message: t('account.passkey.saved') })
      closeEditor()
      await mutate()
    } catch (err) {
      showPasskeyError(err, t)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (busy || !removing) return
    setBusy(true)
    const controller = new AbortController()
    operation.current = controller
    try {
      await api.passkey.passkeyRemove(removing.credentialId, {
        headers: await passkeyHeaders(controller.signal),
        signal: controller.signal,
      })
      showNotification({ color: 'teal', message: t('account.passkey.removed') })
      setRemoving(null)
      await mutate()
    } catch (err) {
      showPasskeyError(err, t)
    } finally {
      setBusy(false)
    }
  }

  const title = editing
    ? t(editing === 'new' ? 'account.passkey.add' : 'account.passkey.rename')
    : t(removing ? 'account.passkey.remove' : 'account.passkey.title')

  return (
    <DraggableModal
      appearance={editing ? 'form' : 'compact'}
      opened
      onClose={editing ? closeEditor : removing ? closeConfirmation : onClose}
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
            <FormActions onCancel={closeEditor} cancelLabel={t('common.modal.cancel')}
              submitLabel={t('common.modal.confirm')} saving={busy}
              submitDisabled={!name.trim() || (editing === 'new' && !password)} />
          </Stack>
        </form>
      ) : removing ? (
        <Stack>
          <Text>{t('account.passkey.remove_confirm', { name: removing.name || t('account.passkey.unnamed') })}</Text>
          <FormActions onCancel={closeConfirmation} cancelLabel={t('common.modal.cancel')}
            submitLabel={t('account.passkey.remove')} submitColor="red" saving={busy} onSubmitClick={remove} />
        </Stack>
      ) : (
        <Stack inert={busy} aria-busy={busy || undefined}>
          <Text size="sm" c="dimmed">
            {t('account.passkey.description')}
          </Text>
          {!supportsPasskeys() && <Alert color="yellow">{t('account.passkey.unsupported')}</Alert>}
          {isLoading && <Loader mx="auto" />}
          {error && <Alert color="red">{t('account.passkey.load_failed')}</Alert>}
          {passkeys?.map((passkey) => (
            <Group key={passkey.credentialId} align="flex-start" wrap="wrap">
              <Stack gap={0} style={{ overflowWrap: 'anywhere', flex: '1 1 8ch' }}>
                <Text>{passkey.name || t('account.passkey.unnamed')}</Text>
                <Text size="xs" c="dimmed">
                  {t('account.passkey.created', { date: dayjs(passkey.createdAt).format('LLL') })}
                </Text>
              </Stack>
              {/* Center the actions on the first name line, independent of wrapping and the date. */}
              <Group gap="xs" wrap="nowrap" ms="auto" fz="md" lh="md" h="1lh">
                <Button
                  size="xs"
                  variant="subtle"
                  onClick={() => {
                    setName(passkey.name ?? '')
                    setEditing(passkey)
                  }}
                >
                  {t('account.passkey.rename')}
                </Button>
                <Button size="xs" variant="subtle" color="red" onClick={() => setRemoving(passkey)}>
                  {t('account.passkey.remove')}
                </Button>
              </Group>
            </Group>
          ))}
          <Button
            disabled={!supportsPasskeys() || !passkeys || passkeys.length >= 10}
            onClick={() => {
              setName('')
              setPassword('')
              setEditing('new')
            }}
          >
            {t('account.passkey.add')}
          </Button>
          {passkeys && passkeys.length >= 10 && (
            <Text size="sm" c="dimmed">
              {t('account.passkey.limit')}
            </Text>
          )}
        </Stack>
      )}
    </DraggableModal>
  )
}
