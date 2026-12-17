import { Alert, Checkbox, Group, NumberInput, Radio, Stack, Text, Textarea, VisuallyHidden } from '@mantine/core'
import { useForm } from '@mantine/form'
import { mdiPencilOutline, mdiPlus } from '@mdi/js'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TicketDialog } from './TicketVisuals'
import { ticketTime } from './TicketPresentation'
import styles from '../TicketWorkspace.module.css'
import layout from '../TicketDetails.module.css'
import { TicketDateField } from './TicketDateField'
import { type ComparisonRow, TicketComparison, useTicketComparison } from './TicketComparison'
import { FormActions } from '@Components/ui/FormActions'
import { MutationFeedback, TicketDiscardDialog } from './TicketFeedback'
import type { FollowUp, TicketDetailsData } from '../api/serviceTicketsApi'
import { isBusinessDate } from '../model/ticketFilters'
import { normalizeTicketText } from '../model/ticketText'
import { type DraftRegistration, useTicketDraft } from '../hooks/useTicketDraft'
import { useTicketFormFocus } from '../hooks/useTicketFormFocus'
import type { TicketMutation } from '../hooks/useTicketMutation'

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

export function TicketFollowUpForm({ url, owner, register, detail, occupiedDates, item, onClose, onKeep, mutation,
  reload, showOccupied, disabled, datesNotice }: {
  url: string; owner: string; register: DraftRegistration; detail: TicketDetailsData
  occupiedDates: readonly string[]; item?: FollowUp; onClose: () => void; onKeep: () => void; mutation: TicketMutation
  reload: () => Promise<{ detail: TicketDetailsData; item?: FollowUp } | undefined>; showOccupied: (id: string) => void
  disabled: boolean; datesNotice: ReactNode
}) {
  const { t } = useTranslation()
  const initialDate = detail.todayFollowUpId ? null : detail.businessToday
  const [etag, setEtag] = useState(detail.etag)
  const [baseline, setBaseline] = useState(item)
  const [discard, setDiscard] = useState(false)
  const { latest, compare, compareError, closeComparison } = useTicketComparison(mutation.error, reload)
  const reserved = occupiedDates.filter((day) => day !== baseline?.followUpDate)
  const fieldErrors = mutation.error?.fieldErrors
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
  // Only an untouched new record can adopt a refreshed ticket or business day.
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
  const saving = mutation.busy && !mutation.pending
  const close = () => { if (!locked) { if (dirty) setDiscard(true); else onClose() } }
  const submit = form.onSubmit((values) => {
    if (locked || disabled || detail.ticket.completedAt) return
    void mutation.submit({ url: item ? `${url}/${item.id}` : url, method: item ? 'put' : 'post', etag: dirty || item ? etag : detail.etag,
      data: normalize(values), type: item ? 'follow_up.update' : 'follow_up.create' })
  }, focusInvalid)
  const changeBaseline = (keep: boolean) => {
    if (!latest) return
    setEtag(latest.detail.etag)
    setBaseline(latest.item)
    const values = valuesFor(latest.item, initialDate)
    form.setInitialValues(values)
    if (!keep) form.setValues(values)
    mutation.clearError()
    closeComparison()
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
  const body = <Stack gap="sm">
    {datesNotice}
    <MutationFeedback mutation={mutation} copyText={() => form.values.content} onOccupied={showOccupied} onCompare={compare} />
    {compareError && <Alert color="red">{t('serviceTickets.load_error')}</Alert>}
    {etag !== detail.etag && (dirty || item) && <Alert color="yellow">{t('serviceTickets.external_change')}</Alert>}
    {draft.banner}
    <form ref={formRef} onSubmit={submit} noValidate aria-busy={saving}>
      <Stack gap="sm">
        <Stack inert={locked || Boolean(detail.ticket.completedAt) || undefined}>
          <div className={item ? layout.editorGrid : layout.composerGrid}>
            <TicketDateField inDialog compact={!item} label={t('serviceTickets.follow_up_date')} required minDate={detail.ticket.startDate}
              maxDate={detail.businessToday} submittedDates={reserved} submittedLabel={(date) => t('serviceTickets.has_follow_up', { date })}
              excludeSubmittedDates {...form.getInputProps('followUpDate')} error={firstError('followUpDate')} />
            <Checkbox.Group label={t('serviceTickets.time_slots')} required {...form.getInputProps('timeSlots')}
              description={slotsError ? undefined : t('serviceTickets.choose_slots')} descriptionProps={{ id: slotsMessageId, component: VisuallyHidden }}
              error={slotsError} errorProps={{ id: slotsMessageId }}>
              <Group className={layout.choices}>{slots.map((slot) => <Checkbox value={slot} key={slot} label={t(`serviceTickets.${slot}`)}
                aria-describedby={slotsMessageId} aria-invalid={Boolean(slotsError)} />)}</Group>
            </Checkbox.Group>
            <Radio.Group label={t('serviceTickets.handling_method')} required {...form.getInputProps('handlingMethod')}
              error={methodError} errorProps={{ id: methodErrorId }}>
              <Group className={layout.choices}>
                <Radio {...methodProps} value="remote" label={t('serviceTickets.remote')} />
                <Radio {...methodProps} value="on_site" label={t('serviceTickets.on_site')} />
              </Group>
            </Radio.Group>
            {form.values.handlingMethod === 'on_site' && <NumberInput label={t('serviceTickets.travel_hours')} aria-label={t('serviceTickets.travel_hours')} required min={1} max={24}
              allowDecimal={false} clampBehavior="none" {...form.getInputProps('travelHours')} error={firstError('travelHours')} />}
          </div>
          <div className={layout.contentField}>
            <Textarea required label={t('serviceTickets.follow_up_content')} aria-label={t('serviceTickets.follow_up_content')}
              placeholder={t('serviceTickets.follow_up_placeholder')} rows={item ? 4 : 6} resize="vertical"
              {...form.getInputProps('content')} error={firstError('content')} />
            <Text size="xs" c="dimmed" className={layout.counter}>{form.values.content.length} / 4000</Text>
          </div>
          {item && <Text size="xs" className={styles.editorMeta}>{t('serviceTickets.author')}: {item.authorName} · {ticketTime(item.createdAt)} {t('serviceTickets.beijing')}</Text>}
        </Stack>
        <FormActions onCancel={close} cancelDisabled={locked} cancelLabel={t('common.modal.cancel')}
          submitLabel={t(item ? 'serviceTickets.save_changes' : 'serviceTickets.save_follow_up')}
          saving={saving} submitDisabled={locked || disabled || Boolean(detail.ticket.completedAt) || Boolean(item && !dirty)} />
      </Stack>
    </form>
  </Stack>
  return <>
    <TicketDialog appearance="form" icon={item ? mdiPencilOutline : mdiPlus} opened onClose={close} size="lg"
      title={t(item ? 'serviceTickets.edit_follow_up' : 'serviceTickets.new_follow_up')}
      withCloseButton={!locked} closeOnEscape={!locked} closeOnClickOutside={!locked}>{body}</TicketDialog>
    <TicketDiscardDialog opened={discard} close={() => setDiscard(false)} keep={item ? undefined : onKeep}
      discard={() => { draft.forget(); onClose() }} />
    <TicketComparison rows={latest && comparisonRows(latest.item)} onClose={closeComparison} changeBaseline={changeBaseline} />
  </>
}
