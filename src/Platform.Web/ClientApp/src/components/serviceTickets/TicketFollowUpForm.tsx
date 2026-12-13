import { Alert, Button, Checkbox, Group, NumberInput, Radio, Stack, Text, Textarea, VisuallyHidden } from '@mantine/core'
import { useForm } from '@mantine/form'
import { mdiCheck, mdiPencilOutline } from '@mdi/js'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TicketDialog, TicketIcon } from './TicketVisuals'
import { ticketTime } from './TicketPresentation'
import styles from './TicketWorkspace.module.css'
import { TicketDateField } from './TicketDateField'
import { type ComparisonRow, TicketComparison } from './TicketComparison'
import { FormActions } from '@Components/ui/FormActions'
import { MutationFeedback, TicketDiscardDialog } from './TicketFeedback'
import type { FollowUp, TicketDetailsData } from './serviceTicketsApi'
import { isBusinessDate } from './ticketFilters'
import { normalizeTicketText } from './ticketText'
import { type DraftRegistration, useTicketDraft } from './useTicketDraft'
import { useTicketFormFocus } from './useTicketFormFocus'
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
  const fieldErrors = showFeedback ? mutation.error?.fieldErrors : undefined
  const { formRef, focusInvalid } = useTicketFormFocus(fieldErrors)
  const slotsMessageId = useId()
  const methodErrorId = useId()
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
  // A backfill can reset the composer before its refreshed ticket arrives. Adopt the
  // new version only while this is an untouched new form, never over an edit.
  if (!item && !dirty && etag !== detail.etag) setEtag(detail.etag)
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
  }, (errors) => { onInvalid?.(); focusInvalid(errors) })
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
  const comparisonRows = (record?: FollowUp): ComparisonRow[] => {
    const mine = normalize(form.values)
    const saved = normalize(valuesFor(record))
    const row = (key: keyof typeof mine, field: string, display: (value: typeof mine) => string | null): ComparisonRow => ({
      field, mine: display(mine) || '—', latest: display(saved) || '—',
      changed: JSON.stringify(mine[key]) !== JSON.stringify(saved[key]),
    })
    return [
      row('followUpDate', t('serviceTickets.follow_up_date'), (value) => value.followUpDate),
      row('timeSlots', t('serviceTickets.time_slots'), ({ timeSlots }) => timeSlots.map((slot) => t(`serviceTickets.${slot}`)).join(' / ')),
      row('handlingMethod', t('serviceTickets.handling_method'), ({ handlingMethod }) => handlingMethod && t(`serviceTickets.${handlingMethod}`)),
      row('travelHours', t('serviceTickets.travel_label'), ({ handlingMethod, travelHours }) => handlingMethod === 'remote' ? t('serviceTickets.not_applicable')
        : typeof travelHours === 'number' ? t('serviceTickets.hours', { count: travelHours }) : null),
      row('content', t('serviceTickets.follow_up_content'), (value) => value.content),
    ]
  }
  const firstError = (field: string) => form.errors[field] || (fieldErrors?.[field]?.[0] ? t('serviceTickets.check_field') : undefined)
  const slotsError = firstError('timeSlots')
  const methodError = firstError('handlingMethod')
  const methodProps = { required: true, 'aria-invalid': Boolean(methodError), 'aria-describedby': methodError ? methodErrorId : undefined }
  const feedback = <MutationFeedback mutation={mutation} copyText={() => form.values.content} onOccupied={showOccupied}
    onCompare={() => { setCompareError(false); void reload().then((fresh) => fresh ? setLatest(fresh) : setCompareError(true)).catch(() => setCompareError(true)) }} />
  const body = <Stack gap="sm" display={collapsed && !mutation.error ? 'none' : undefined}>
    {showFeedback && feedback}
    {compareError && <Alert color="red">{t('serviceTickets.load_error')}</Alert>}
    {!collapsed && etag !== detail.etag && (dirty || item) && <Alert color="yellow">{t('serviceTickets.external_change')}</Alert>}
    {!collapsed && draft.banner}
    <form hidden={collapsed} ref={formRef} id={!item ? addFollowUpFormId : undefined} onSubmit={submit} noValidate aria-busy={mutation.busy}>
      <Stack gap="sm">
        <Stack inert={locked || Boolean(detail.ticket.completedAt) || undefined}>
          <div className={`${styles.composerGrid}${item ? ` ${styles.editorComposer}` : ''}`}>
            <TicketDateField inDialog label={t('serviceTickets.follow_up_date')} required minDate={detail.ticket.startDate}
              maxDate={detail.businessToday} submittedDates={reserved} submittedLabel={(date) => t('serviceTickets.has_follow_up', { date })}
              excludeSubmittedDates {...form.getInputProps('followUpDate')} error={firstError('followUpDate')} />
            <Checkbox.Group label={t('serviceTickets.time_slots')} required {...form.getInputProps('timeSlots')}
              description={slotsError ? undefined : t('serviceTickets.choose_slots')} descriptionProps={{ id: slotsMessageId, component: VisuallyHidden }}
              error={slotsError} errorProps={{ id: slotsMessageId }}>
              <Group className={styles.choices}>{slots.map((slot) => <Checkbox value={slot} key={slot} label={t(`serviceTickets.${slot}`)}
                aria-describedby={slotsMessageId} aria-invalid={Boolean(slotsError)} />)}</Group>
            </Checkbox.Group>
            <Radio.Group label={t('serviceTickets.handling_method')} required {...form.getInputProps('handlingMethod')}
              error={methodError} errorProps={{ id: methodErrorId }}>
              <Group className={styles.choices}>
                <Radio {...methodProps} value="remote" label={t('serviceTickets.remote')} />
                <Radio {...methodProps} value="on_site" label={t('serviceTickets.on_site')} />
              </Group>
            </Radio.Group>
            {form.values.handlingMethod === 'on_site' && <NumberInput label={t('serviceTickets.travel_hours')} aria-label={t('serviceTickets.travel_hours')} required min={1} max={24}
              allowDecimal={false} clampBehavior="none" {...form.getInputProps('travelHours')} error={firstError('travelHours')} />}
          </div>
          <div><Textarea required label={t('serviceTickets.follow_up_content')} aria-label={t('serviceTickets.follow_up_content')}
            placeholder={t('serviceTickets.follow_up_placeholder')} minRows={item ? 4 : 3}
            {...form.getInputProps('content')} error={firstError('content')} />
            <Text size="xs" c="dimmed" ta="end" mt={3}>{form.values.content.length} / 4000</Text></div>
          {item && <Text size="xs" className={styles.editorMeta}>{t('serviceTickets.author')}: {item.authorName} · {ticketTime(item.createdAt)} {t('serviceTickets.beijing')}</Text>}
        </Stack>
        {onClose ? <FormActions onCancel={close} cancelDisabled={locked} cancelLabel={t('common.modal.cancel')} submitLabel={t('serviceTickets.save_changes')}
          saving={mutation.busy} submitDisabled={locked || disabled || Boolean(detail.ticket.completedAt) || !dirty} /> :
          <div className={styles.composerActions}><Button variant="subtle" onClick={onCollapse} disabled={locked}>{t('serviceTickets.collapse')}</Button>
            <Button type="submit" leftSection={<TicketIcon path={mdiCheck} />} loading={mutation.busy} disabled={locked || disabled || Boolean(detail.ticket.completedAt)}>{t('serviceTickets.save_follow_up')}</Button></div>}
      </Stack>
    </form>
  </Stack>
  return <>
    {item ? <TicketDialog appearance="form" icon={mdiPencilOutline} opened onClose={close} size="lg" title={t('serviceTickets.edit_follow_up')}
      withCloseButton={!locked} closeOnEscape={!locked} closeOnClickOutside={!locked}>{body}</TicketDialog> : body}
    {onClose && <TicketDiscardDialog opened={discard} close={() => setDiscard(false)} discard={() => { draft.forget(); onClose() }} />}
    <TicketComparison rows={latest && comparisonRows(latest.item)} onClose={() => setLatest(undefined)} changeBaseline={changeBaseline} />
  </>
}
