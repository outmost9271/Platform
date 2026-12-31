import { Alert, Group, Loader, ScrollArea, SimpleGrid, Stack, Switch, Text, TextInput } from '@mantine/core'
import { useForm } from '@mantine/form'
import { useModals } from '@mantine/modals'
import { showNotification } from '@mantine/notifications'
import { isAxiosError } from 'axios'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { getApiErrorMessage, isConflictError, isForbiddenError, isNotFoundError, isUnauthorizedError } from '@Shared/api/httpError'
import { WorkspacePending } from '@Shared/layout/ReadFeedback'
import { RecordDialog } from '@Shared/ui/BusinessTable'
import { ConfirmRowAction } from '@Shared/ui/ConfirmRowAction'
import { Empty } from '@Shared/ui/Empty'
import { FormActions } from '@Shared/ui/FormActions'
import { useDelayedFlag } from '@Shared/ui/PendingRegion'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import {
  bindingsUrl, hasControlCharacters, readBindings, validBindingName, writeBinding, type ATrustBinding, type BindingChange,
} from '../api/atrustBindings'
import { useEditorLock } from '../hooks/useAdminEditor'
import { useAdminReadOptions } from '../hooks/useAdminReadOptions'
import { firstLineSwitchStyles, SwitchLabel } from './SwitchLabel'
import classes from '../Users.module.css'

export function ATrustBindingsModal({ userId, name, builtIn, onClose }: {
  userId: string; name: string; builtIn: boolean; onClose: () => void
}) {
  const { t } = useTranslation()
  const { modals } = useModals()
  const [denied, setDenied] = useState(false)
  const { busy, beginSave, unlock, requestClose } = useEditorLock(true, onClose)
  const [failure, setFailure] = useState('')
  const session = useRef<AbortController | null>(null)
  const url = bindingsUrl(userId)
  const { data, error, isValidating, mutate } = useSWR<ATrustBinding[] | null>(url, readBindings, {
    ...useAdminReadOptions(() => setDenied(true)),
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    dedupingInterval: 0,
  })
  useLayoutEffect(() => {
    const controller = new AbortController()
    session.current = controller
    return () => {
      // A confirmation or token request can outlive the selected user.
      controller.abort()
      void mutate(undefined, { revalidate: false })
    }
  }, [mutate])

  const validate = (value: string) => validBindingName(value) ? null : t('admin.atrust.invalid')
  const form = useForm({
    initialValues: { directoryName: '', loginName: '' },
    validate: { directoryName: validate, loginName: validate },
  })

  async function changeBinding(change: BindingChange) {
    const signal = session.current?.signal
    if (!signal || signal.aborted || !data || denied || error || isValidating || !beginSave()) return
    setFailure('')
    try {
      try {
        await writeBinding(url, change, signal)
        if (signal.aborted) return
        if (change.action === 'add') form.reset()
        showNotification({ color: 'teal', message: t('admin.atrust.saved') })
      } catch (reason) {
        if (signal.aborted) return
        if (isUnauthorizedError(reason) || isForbiddenError(reason)) return setDenied(true)
        const status = isAxiosError(reason) ? reason.response?.status : undefined
        if (isConflictError(reason) || isNotFoundError(reason)) {
          setFailure(t(change.action === 'add' && status === 409 ? 'admin.atrust.duplicate' : 'admin.atrust.conflict'))
        } else if (!status || status >= 500) {
          setFailure(t('admin.atrust.uncertain'))
        } else {
          setFailure(getApiErrorMessage(reason, t('admin.atrust.failed')))
          return
        }
      }
      // Keep the dialog locked until the GET supplies fresh revisions. A retry only repeats this read.
      await mutate()
    } finally {
      unlock()
    }
  }

  const showProgress = useDelayedFlag(busy && !form.submitting)
  const blocked = denied || data === null
  return <RecordDialog title={`${t('admin.atrust.title')} · ${name}`} onClose={requestClose} busy={busy} paused={modals.length > 0}>
    {blocked && <Alert color="orange">{t(denied ? 'admin.atrust.denied' : 'admin.atrust.unavailable')}</Alert>}
    {!blocked && failure && <Alert color="red" role="alert">{failure}</Alert>}
    {!blocked && error && <RetryNotice loading={isValidating} onRetry={() => void mutate()} retryLabel={t('common.button.retry')}>
      {getApiErrorMessage(error, t('admin.atrust.read_failed'))}
    </RetryNotice>}
    {!blocked && !error && !data && <WorkspacePending />}
    {!blocked && !error && data && <>
      {builtIn && <Alert color="orange">{t('admin.atrust.built_in_warning')}</Alert>}
      <Stack gap={4}>
        <Group gap="xs" wrap="nowrap">
          <Text size="sm" fw={500}>{t('admin.atrust.immediate')}</Text>
          {showProgress && <Loader size="xs" />}
        </Group>
        <Text size="sm" c="dimmed">{t('admin.atrust.shared')}</Text>
      </Stack>
      {data.length === 0 ? <Empty appearance="compact" description={t('admin.atrust.empty')} /> : (
        <ScrollArea.Autosize mah="min(240px, 30dvh)" scrollbarSize={5} offsetScrollbars="present"
          classNames={{ content: classes.choiceContent }}>
          <Stack gap="sm" p={4} style={{ whiteSpace: 'pre-wrap' }}>
            {data.map((binding) => {
              const { id, directoryName, loginName, enabled } = binding
              return <Group key={id} role="group" aria-label={`${directoryName} / ${loginName}`} wrap="nowrap" align="flex-start" gap="sm">
                <Switch flex={1} miw={0} styles={firstLineSwitchStyles} checked={enabled} disabled={isValidating}
                  label={SwitchLabel(loginName, `${t('admin.atrust.directoryName')}: ${directoryName}`)}
                  aria-label={t('admin.atrust.enable', { directoryName, loginName })}
                  onChange={() => void changeBinding({ action: 'toggle', binding })} />
                <ConfirmRowAction action="delete" label={t('admin.atrust.remove')} disabled={isValidating}
                  message={t('admin.atrust.confirm', { name, directoryName, loginName })}
                  onConfirm={() => changeBinding({ action: 'remove', binding })} />
              </Group>
            })}
          </Stack>
        </ScrollArea.Autosize>
      )}
      <form noValidate onSubmit={(event) => form.onSubmit(
        (values) => changeBinding({ action: 'add', ...values }),
        (errors) => form.getInputNode(Object.keys(errors)[0])?.focus()
      )(event)}>
        <Stack gap="sm">
          <SimpleGrid cols={2}>
            {(['directoryName', 'loginName'] as const).map((field) => (
              <TextInput key={field} required autoComplete="off" spellCheck={false} label={t(`admin.atrust.${field}`)}
                {...form.getInputProps(field)} onPaste={(event) => {
                  // Single-line inputs silently remove pasted line breaks, changing the identity.
                  if (!hasControlCharacters(event.clipboardData.getData('text'))) return
                  event.preventDefault()
                  form.setFieldValue(field, '')
                  form.setFieldError(field, t('admin.atrust.invalid'))
                }} />
            ))}
          </SimpleGrid>
          <Text size="xs" c="dimmed">{t('admin.atrust.hint')}</Text>
          <FormActions onCancel={requestClose} cancelLabel={t('common.modal.close')} submitLabel={t('admin.atrust.add')}
            saving={form.submitting} submitDisabled={isValidating} />
        </Stack>
      </form>
    </>}
  </RecordDialog>
}
