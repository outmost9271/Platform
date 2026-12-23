import { Alert, Button, Code, Group, Stack, Text } from '@mantine/core'
import { mdiAlertCircleOutline, mdiAlertOutline, mdiClockOutline } from '@mdi/js'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useBeforeUnload, useBlocker } from 'react-router'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { TicketDialog, TicketIcon } from './TicketVisuals'
import type { TicketMutation } from '../hooks/useTicketMutation'

export function TicketLoginNotice() {
  const { t } = useTranslation()
  return <Alert>
    <Group gap="sm">
      {t('serviceTickets.login')}
      <Button component={Link} to="/account/login">{t('serviceTickets.login_again')}</Button>
    </Group>
  </Alert>
}

export function TicketLoadError({ retry, children }: { retry: () => unknown; children?: ReactNode }) {
  const { t } = useTranslation()
  return <RetryNotice appearance="quiet" onRetry={retry} retryLabel={t('customers.retry')}>
    {children ?? t('serviceTickets.load_error')}
  </RetryNotice>
}

export function TicketLeaveDialog({ dirty, locked, onKeep, onDiscard, allowNavigation }: {
  dirty: boolean; locked: boolean; onKeep: () => void; onDiscard: () => void; allowNavigation?: () => boolean
}) {
  const { t } = useTranslation()
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const section = (search: string) => new URLSearchParams(search).get('section')
    if (allowNavigation?.()) return false
    return (dirty || locked) && (currentLocation.pathname !== nextLocation.pathname || section(currentLocation.search) !== section(nextLocation.search))
  })
  useBeforeUnload((event) => { if (dirty || locked) { event.preventDefault(); event.returnValue = '' } })
  if (blocker.state !== 'blocked') return null
  return <TicketDialog opened icon={mdiAlertOutline} tone="warning" onClose={blocker.reset} title={t('serviceTickets.unsaved')}>
    <Stack>
      <Text>{t(locked ? 'serviceTickets.pending_leave' : 'serviceTickets.draft_note')}</Text>
      <Group justify="flex-end">
        <Button variant="default" onClick={blocker.reset}>{t('serviceTickets.continue_editing')}</Button>
        {!locked && <Button variant="light" onClick={() => { onKeep(); blocker.proceed() }}>{t('serviceTickets.keep_leave')}</Button>}
        {!locked && <Button color="red" onClick={() => { onDiscard(); blocker.proceed() }}>{t('serviceTickets.discard_leave')}</Button>}
      </Group>
    </Stack>
  </TicketDialog>
}

export function TicketDiscardDialog({ opened, close, discard, keep }: { opened: boolean; close: () => void; discard: () => void; keep?: () => void }) {
  const { t } = useTranslation()
  return <TicketDialog opened={opened} icon={mdiAlertOutline} tone="warning" onClose={close} title={t('serviceTickets.unsaved')}>
    <Group justify="flex-end">
      <Button variant="default" data-autofocus onClick={close}>{t('serviceTickets.continue_editing')}</Button>
      {keep && <Button variant="light" onClick={keep}>{t('serviceTickets.keep_close')}</Button>}
      <Button color="red" onClick={discard}>{t('serviceTickets.discard')}</Button>
    </Group>
  </TicketDialog>
}

export function MutationFeedback({ mutation, onCompare, onOccupied, copyText }: {
  mutation: TicketMutation; onCompare?: () => void; onOccupied?: (id: string) => void; copyText?: () => string
}) {
  const { t } = useTranslation()
  const [copyVisible, setCopyVisible] = useState(false)
  const { busy, pending, recover, canRetry, error } = mutation
  const conflict = error?.code === 'ticket_version_mismatch' || error?.code === 'ticket_state_changed'
  const followUpId = error?.context?.followUpId
  return <>
    {pending && <Alert color="orange" variant="light" icon={<TicketIcon path={mdiClockOutline} />} role="status" title={t('serviceTickets.pending')}>
      <Stack gap="xs">
        <Text size="sm">{t('serviceTickets.pending_note')}</Text>
        <Code style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>{pending.id}</Code>
        <Group gap={6}>
          <Button size="compact-sm" variant="light" disabled={busy} onClick={() => void recover('query')}>{t('serviceTickets.query_receipt')}</Button>
          {canRetry && <Button size="compact-sm" variant="default" disabled={busy} onClick={() => void recover('retry')}>{t('serviceTickets.retry_original')}</Button>}
          <Button size="compact-sm" variant="default" disabled={busy} onClick={() => void recover('resolve')}>{t('serviceTickets.resolve_operation')}</Button>
        </Group>
      </Stack>
    </Alert>}
    {error && <Alert color={conflict || followUpId ? 'orange' : 'red'} variant="light"
      icon={<TicketIcon path={mdiAlertCircleOutline} />} role="alert">
      <Stack gap="xs">
        <Text size="sm">{t(`serviceTickets.error_${error.status === 401 || error.status === 403 ? error.status : error.code ?? error.status ?? 'generic'}`,  { defaultValue: t('serviceTickets.error_generic') })}</Text>
        {error.status === 429 && error.retryAfter && <Text size="sm">{t('serviceTickets.retry_after', { value: error.retryAfter })}</Text>}
        {conflict && onCompare && <Button variant="light" onClick={onCompare}>{t('serviceTickets.compare')}</Button>}
        {followUpId && onOccupied && <Button variant="light" onClick={() => onOccupied(followUpId)}>{t('serviceTickets.show_follow_up')}</Button>}
        {error.status === 401 && <Group>
          {copyText && <Button variant="default" onClick={() => setCopyVisible(!copyVisible)}>{t('serviceTickets.show_copy')}</Button>}
          <Button component="a" href={`/account/login?from=${encodeURIComponent(location.pathname + location.search)}`}>{t('serviceTickets.login_again')}</Button>
        </Group>}
        {copyVisible && error.status === 401 && <Text style={{ whiteSpace: 'pre-wrap' }}>{copyText?.()}</Text>}
      </Stack>
    </Alert>}
  </>
}
