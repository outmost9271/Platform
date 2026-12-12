import { Alert, Button, Group, Stack, Text, TextInput, Textarea } from '@mantine/core'
import { mdiCheckCircleOutline, mdiDeleteOutline, mdiRefresh, mdiCompare } from '@mdi/js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TicketDialog } from './TicketVisuals'
import styles from './TicketWorkspace.module.css'
import { FormActions } from '@Components/ui/FormActions'
import { MutationFeedback, TicketDiscardDialog } from './TicketFeedback'
import type { FollowUp, TicketDetailsData } from './serviceTicketsApi'
import { normalizeTicketText } from './ticketText'
import { type DraftRegistration, useTicketDraft } from './useTicketDraft'
import { useTicketFormFocus } from './useTicketFormFocus'
import type { TicketMutation } from './useTicketMutation'

export type LifecycleAction = { type: 'complete' | 'reopen' | 'delete' } | { type: 'remove_follow_up'; item: FollowUp }
export function TicketCompletionModal({ action, owner, register, detail, url, onClose, mutation, reload }: {
  action: LifecycleAction; owner: string; register: DraftRegistration; detail: TicketDetailsData; url: string; onClose: () => void
  mutation: TicketMutation; reload: () => Promise<TicketDetailsData | undefined>
}) {
  const { t } = useTranslation()
  const ticket = detail.ticket
  const [etag, setEtag] = useState(detail.etag)
  const [value, setValue] = useState('')
  const [touched, setTouched] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [latest, setLatest] = useState<TicketDetailsData>()
  const [compareError, setCompareError] = useState(false)
  const complete = action.type === 'complete'
  const reopen = action.type === 'reopen'
  const deletion = action.type === 'delete'
  const item = action.type === 'remove_follow_up' ? action.item : undefined
  const writingText = complete || reopen
  const { formRef, focusInvalid } = useTicketFormFocus(mutation.error?.fieldErrors)
  const textField = complete ? 'completionDetails' : 'reason'
  const textError = mutation.error?.fieldErrors?.[textField]?.[0] ? t('serviceTickets.check_field') : undefined
  const text = normalizeTicketText(value)
  const dirty = writingText && Boolean(text)
  const max = complete ? 4000 : 1000
  const invalid = writingText ? !text || text.length > max || value.includes('\0')
    : deletion && ticket.displayNumber.toUpperCase() !== value.trim().toUpperCase()
  const locked = mutation.busy || Boolean(mutation.pending)
  const incompatible = complete ? Boolean(ticket.completedAt) || detail.followUpCount === 0
    : reopen ? !ticket.completedAt : Boolean(item && ticket.completedAt)
  const close = () => { if (!locked) { if (dirty) setDiscard(true); else onClose() } }
  const draft = useTicketDraft(owner, `${ticket.id}:${action.type}`, dirty, value, () => value, setValue, register)
  const title = t(complete ? 'serviceTickets.complete' : reopen ? 'serviceTickets.reopen' : deletion ? 'serviceTickets.delete_ticket' : 'serviceTickets.delete_follow_up')
  return <>
    <TicketDialog appearance={writingText ? 'form' : 'compact'} opened title={title} icon={complete ? mdiCheckCircleOutline : reopen ? mdiRefresh : mdiDeleteOutline}
      tone={complete ? 'success' : writingText ? undefined : 'danger'} size={writingText ? 'lg' : 'md'} onClose={close} withCloseButton={!locked} closeOnEscape={!locked} closeOnClickOutside={!locked}>
      <Stack>
        <MutationFeedback mutation={mutation} copyText={() => value} onCompare={() => {
          setCompareError(false); void reload().then(setLatest).catch(() => setCompareError(true))
        }} />
        {compareError && <Alert color="red">{t('serviceTickets.load_error')}</Alert>}
        {incompatible && <Alert color="yellow">{t(complete && detail.followUpCount === 0 ? 'serviceTickets.completion_needs_follow_up' : 'serviceTickets.error_ticket_state_changed')}</Alert>}
        {draft.banner}
        <form ref={formRef} noValidate aria-busy={mutation.busy} onSubmit={(event) => {
          event.preventDefault()
          setTouched(true)
          if (locked || incompatible) return
          if (invalid) return focusInvalid()
          void mutation.submit({ method: writingText ? 'post' : 'delete', etag,
            url: writingText ? `${url}/${action.type}` : item ? `${url}/follow-ups/${item.id}` : url,
            data: complete ? { completionDetails: text } : reopen ? { reason: text } : undefined,
            confirmation: deletion ? value.trim() : undefined,
            type: item ? 'follow_up.delete' : `ticket.${action.type}` })
        }}>
          <Stack>
            <Stack inert={locked || undefined}>
              <div className={styles.editorMeta}>
                <Text size="sm" fw={650}>{ticket.customerName}</Text>
                <Text size="xs" c="dimmed">{ticket.displayNumber} · {t('serviceTickets.follow_up_count', { count: detail.followUpCount })}</Text>
                {item && <><Text size="sm" mt={6} fw={600}>{item.followUpDate}</Text><Text size="sm" lineClamp={2}>{item.content}</Text></>}
              </div>
              {(reopen || deletion || item) && <Text size="sm">{t(reopen ? 'serviceTickets.reopen_note' : deletion ? 'serviceTickets.delete_ticket_note' : 'serviceTickets.delete_follow_up_note')}</Text>}
              {writingText && <Textarea minRows={4} label={t(complete ? 'serviceTickets.completion_details' : 'serviceTickets.reopen_reason')}
                aria-label={t(complete ? 'serviceTickets.completion_details' : 'serviceTickets.reopen_reason')} required data-path={textField}
                value={value} onChange={(event) => setValue(event.currentTarget.value)} onBlur={() => setTouched(true)}
                placeholder={t(complete ? 'serviceTickets.complete_placeholder' : 'serviceTickets.reopen_placeholder')}
                description={`${value.length} / ${max}`} error={touched && invalid ? t(text ? 'serviceTickets.length_error' : 'serviceTickets.required', { max }) : textError} />}
              {deletion && <TextInput label={t('serviceTickets.confirmation')} required autoComplete="off" data-autofocus
                value={value} onChange={(event) => setValue(event.currentTarget.value)} onBlur={() => setTouched(true)}
                error={touched && invalid ? t('serviceTickets.confirmation_error') : undefined} />}
            </Stack>
            <FormActions onCancel={close} cancelDisabled={locked} cancelLabel={t('common.modal.cancel')}
              submitLabel={t(complete ? 'serviceTickets.confirm_complete' : reopen ? 'serviceTickets.confirm_reopen' : 'serviceTickets.permanent_delete')}
              saving={mutation.busy} submitDisabled={locked || incompatible || (deletion && invalid)} submitColor={writingText ? undefined : 'red'} />
          </Stack>
        </form>
      </Stack>
    </TicketDialog>
    <TicketDiscardDialog opened={discard} close={() => setDiscard(false)} discard={() => { draft.forget(); onClose() }} />
    <TicketDialog icon={mdiCompare} opened={Boolean(latest)} onClose={() => setLatest(undefined)} title={t('serviceTickets.compare')}>
      {latest && <Stack>
        <Text>{t('serviceTickets.your_input')}: {value}</Text>
        <Text>{t('serviceTickets.latest_record')}: {latest.ticket.customerName} · {latest.ticket.displayNumber} · {t(latest.ticket.completedAt ? 'serviceTickets.completed' : 'serviceTickets.active')} · {t('serviceTickets.follow_up_count', { count: latest.followUpCount })}</Text>
        {latest.ticket.completionDetails && <Text>{latest.ticket.completionDetails}</Text>}
        <Group><Button variant="default" onClick={() => { setValue(''); setEtag(latest.etag); mutation.clearError(); setLatest(undefined) }}>{t('serviceTickets.load_latest')}</Button>
          <Button onClick={() => { setEtag(latest.etag); mutation.clearError(); setLatest(undefined) }}>{t('serviceTickets.keep_latest')}</Button></Group>
      </Stack>}
    </TicketDialog>
  </>
}
