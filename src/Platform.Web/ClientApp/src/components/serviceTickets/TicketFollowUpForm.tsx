import { Alert, Button, Checkbox, Group, NumberInput, Radio, SimpleGrid, Stack, Text, Textarea } from '@mantine/core'
import { useForm } from '@mantine/form'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { TicketDateField } from './TicketDateField'
import { FormActions } from '@Components/ui/FormActions'
import { MutationFeedback, TicketDiscardDialog } from './TicketFeedback'
import type { FollowUp, TicketDetailsData } from './serviceTicketsApi'
import { isBusinessDate } from './ticketFilters'
import { normalizeTicketText } from './ticketText'
import { type DraftRegistration, useTicketDraft } from './useTicketDraft'
import type { TicketMutation } from './useTicketMutation'

const slots = ['morning', 'afternoon', 'evening']
const valuesFor = (item?: FollowUp, day?: string | null) => ({
  followUpDate: item?.followUpDate ?? day ?? null,
  timeSlots: item?.timeSlots ?? [],
  handlingMethod: item?.handlingMethod ?? '' as string,
  travelHours: item?.travelHours ?? '' as number | string,
  content: item?.content ?? '',
})
const normalize = (values: ReturnType<typeof valuesFor>) => ({ ...values, content: normalizeTicketText(values.content),
  timeSlots: slots.filter((slot) => values.timeSlots.includes(slot)),
  travelHours: values.handlingMethod === 'on_site' ? values.travelHours : null,
})
export const addFollowUpFormId = 'service-ticket-new-follow-up'

export function TicketFollowUpForm({ url, owner, register, detail, initialDate, occupiedDates, item, onClose, mutation,
  reload, showOccupied, onCollapse, onInvalid, collapsed, disabled, showFeedback = true }: {
  url: string; owner: string; register: DraftRegistration; detail: TicketDetailsData; initialDate?: string | null
  occupiedDates: readonly string[]; item?: FollowUp; onClose?: () => void; mutation: TicketMutation
  reload: () => Promise<{ detail: TicketDetailsData; item?: FollowUp } | undefined>; showOccupied: (id: string) => void
  onCollapse?: () => void; onInvalid?: () => void; collapsed?: boolean; disabled?: boolean; showFeedback?: boolean
}) {
  const { t } = useTranslation()
  const [etag, setEtag] = useState(detail.etag)
  const [baseline, setBaseline] = useState(item)
  const [discard, setDiscard] = useState(false)
  const [latest, setLatest] = useState<{ detail: TicketDetailsData; item?: FollowUp }>()
  const [compareError, setCompareError] = useState(false)
  const reserved = occupiedDates.filter((day) => day !== baseline?.followUpDate)
  const form = useForm({
    initialValues: valuesFor(item, initialDate),
    validateInputOnBlur: true,
    validate: {
      followUpDate: (value) => !value ? t('serviceTickets.required') : !isBusinessDate(value) || value < detail.ticket.startDate || value > detail.businessToday
        ? t('serviceTickets.follow_up_date_error') : reserved.includes(value) ? t('serviceTickets.duplicate_date') : null,
      timeSlots: (value) => value.length ? null : t('serviceTickets.choose_slots'),
      handlingMethod: (value) => value ? null : t('serviceTickets.required'),
      travelHours: (value, values) => values.handlingMethod !== 'on_site' || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 24)
        ? null : t('serviceTickets.travel_error'),
      content: (value) => !normalizeTicketText(value) ? t('serviceTickets.follow_up_required') : normalizeTicketText(value).length > 4000 || value.includes('\0')
        ? t('serviceTickets.length_error', { max: 4000 }) : null,
    },
  })
  const dirty = JSON.stringify(normalize(form.values)) !== JSON.stringify(normalize(form.getInitialValues()))
  useEffect(() => {
    if (!item && !dirty && form.getInitialValues().followUpDate !== (initialDate ?? null)) {
      const updated = valuesFor(undefined, initialDate)
      form.setInitialValues(updated)
      form.setValues(updated)
    }
  }, [dirty, initialDate, item, form])
  const draft = useTicketDraft(owner, `${detail.ticket.id}:${item?.id ?? 'follow-up'}`, dirty, form.values, () => form.values.content, form.setValues, register)
  const locked = mutation.busy || Boolean(mutation.pending)
  const close = () => { if (!locked && onClose) { if (dirty) setDiscard(true); else onClose() } }
  const submit = form.onSubmit((values) => {
    if (locked || disabled || detail.ticket.completedAt) return
    void mutation.submit({ url: item ? `${url}/${item.id}` : url, method: item ? 'put' : 'post', etag: dirty || item ? etag : detail.etag,
      data: normalize(values), type: item ? 'follow_up.update' : 'follow_up.create' })
  }, (errors) => { onInvalid?.(); form.getInputNode(Object.keys(errors)[0])?.focus() })
  const changeBaseline = (keep: boolean) => {
    if (!latest) return
    setEtag(latest.detail.etag)
    setBaseline(latest.item)
    const values = valuesFor(latest.item, initialDate)
    form.setInitialValues(values)
    if (!keep) form.setValues(values)
    mutation.clearError()
    setLatest(undefined)
  }
  const firstError = (field: string) => form.errors[field] || (mutation.error?.fieldErrors?.[field]?.[0] ? t('serviceTickets.check_field') : undefined)
  const feedback = <MutationFeedback mutation={mutation} copyText={() => form.values.content} onOccupied={showOccupied}
    onCompare={() => { setCompareError(false); void reload().then(setLatest).catch(() => setCompareError(true)) }} />
  const body = <Stack gap="sm" hidden={collapsed}>
    {showFeedback && feedback}
    {compareError && <Alert color="red">{t('serviceTickets.load_error')}</Alert>}
    {etag !== detail.etag && (dirty || item) && <Alert color="yellow">{t('serviceTickets.external_change')}</Alert>}
    {draft.banner}
    {item && <Text size="sm" c="dimmed">{t('serviceTickets.author')}: {item.authorName}</Text>}
    <form id={!item ? addFollowUpFormId : undefined} onSubmit={submit} noValidate aria-busy={mutation.busy}>
      <Stack gap="sm">
        <Stack inert={locked || Boolean(detail.ticket.completedAt) || undefined}>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <TicketDateField inDialog={Boolean(item)} label={t('serviceTickets.follow_up_date')} required minDate={detail.ticket.startDate}
              maxDate={detail.businessToday} submittedDates={reserved} submittedLabel={(date) => t('serviceTickets.has_follow_up', { date })}
              excludeSubmittedDates {...form.getInputProps('followUpDate')} error={firstError('followUpDate')} />
            <Checkbox.Group label={t('serviceTickets.time_slots')} withAsterisk {...form.getInputProps('timeSlots')} error={firstError('timeSlots')}>
              <Group mt="xs">{slots.map((slot) => <Checkbox value={slot} key={slot} label={t(`serviceTickets.${slot}`)} />)}</Group>
            </Checkbox.Group>
            <Radio.Group label={t('serviceTickets.handling_method')} withAsterisk {...form.getInputProps('handlingMethod')} error={firstError('handlingMethod')}>
              <Group mt="xs"><Radio value="remote" label={t('serviceTickets.remote')} /><Radio value="on_site" label={t('serviceTickets.on_site')} /></Group>
            </Radio.Group>
            {form.values.handlingMethod === 'on_site' && <NumberInput label={t('serviceTickets.travel_hours')} aria-label={t('serviceTickets.travel_hours')} withAsterisk min={1} max={24}
              allowDecimal={false} clampBehavior="none" {...form.getInputProps('travelHours')} error={firstError('travelHours')} />}
          </SimpleGrid>
          <Textarea withAsterisk label={t('serviceTickets.follow_up_content')} aria-label={t('serviceTickets.follow_up_content')} description={`${form.values.content.length} / 4000`} minRows={4}
            {...form.getInputProps('content')} error={firstError('content')} />
        </Stack>
        {onClose ? <FormActions onCancel={close} cancelDisabled={locked} cancelLabel={t('common.modal.cancel')} submitLabel={t('serviceTickets.save_changes')}
          saving={mutation.busy} submitDisabled={locked || disabled || Boolean(detail.ticket.completedAt) || !dirty} /> :
          <Group justify="flex-end"><Button variant="default" onClick={onCollapse} disabled={locked}>{t('serviceTickets.collapse')}</Button>
            <Button type="submit" loading={mutation.busy} disabled={locked || disabled || Boolean(detail.ticket.completedAt)}>{t('serviceTickets.add_follow_up')}</Button></Group>}
      </Stack>
    </form>
  </Stack>
  return <>
    {item ? <DraggableModal opened onClose={close} size="xl" title={t('serviceTickets.edit_follow_up')}
      withCloseButton={!locked} closeOnEscape={!locked} closeOnClickOutside={!locked}>{body}</DraggableModal> : body}
    {onClose && <TicketDiscardDialog opened={discard} close={() => setDiscard(false)} discard={() => { draft.forget(); onClose() }} />}
    <DraggableModal opened={Boolean(latest)} onClose={() => setLatest(undefined)} title={t('serviceTickets.compare')} size="xl">
      {latest && <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          {[{ label: t('serviceTickets.your_input'), values: form.values }, { label: t('serviceTickets.latest_record'), values: valuesFor(latest.item) }].map(({ label, values }) => <div key={label}>
            <Text fw={600}>{label}</Text><Text>{values.followUpDate} · {values.handlingMethod} · {values.timeSlots.join(' / ')} · {values.travelHours}</Text>
            <Text style={{ whiteSpace: 'pre-wrap' }}>{values.content}</Text>
          </div>)}
        </SimpleGrid>
        <Group><Button variant="default" onClick={() => changeBaseline(false)}>{t('serviceTickets.load_latest')}</Button>
          <Button onClick={() => changeBaseline(true)}>{t('serviceTickets.keep_latest')}</Button></Group>
      </Stack>}
    </DraggableModal>
  </>
}
