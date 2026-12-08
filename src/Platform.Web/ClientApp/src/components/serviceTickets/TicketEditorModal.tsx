import { Alert, Button, Group, SimpleGrid, Stack, Text, TextInput, Textarea } from '@mantine/core'
import { useForm } from '@mantine/form'
import { mdiAccountSwitchOutline, mdiPencilOutline, mdiCompare, mdiTicketOutline } from '@mdi/js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { TicketDialog } from './TicketVisuals'
import styles from './TicketWorkspace.module.css'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { TicketLevelLabel } from './TicketPresentation'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { RemoteChoiceSelect } from './RemoteChoiceSelect'
import { MutationFeedback, TicketDiscardDialog, TicketLoadError } from './TicketFeedback'
import { loadProblemLevels, type TicketDetailsData, ticketsUrl } from './serviceTicketsApi'
import { isBusinessDate } from './ticketFilters'
import { normalizeTicketText } from './ticketText'
import { type DraftRegistration, useTicketDraft } from './useTicketDraft'
import type { TicketMutation } from './useTicketMutation'

const createValues = (today: string, detail?: TicketDetailsData) => ({
  title: detail?.ticket.title ?? '',
  description: detail?.ticket.description ?? '',
  customerId: detail?.ticket.customerId ?? null as string | null,
  contactId: detail?.ticket.contact?.id ?? null as string | null,
  type: detail?.ticket.type ?? null as string | null,
  startDate: detail?.ticket.startDate ?? today as string | null,
  faultHandling: {
    problemLevel: detail?.ticket.faultHandling.problemLevel ?? null as string | null,
    productLineId: detail?.ticket.faultHandling.productLineId ?? null as string | null,
  },
})
const normalized = (value: ReturnType<typeof createValues>) => ({ ...value, title: value.title.trim(), description: normalizeTicketText(value.description) })

export function TicketEditorModal({ owner, detail, today, mutation, onClose, register, reload, unavailable }: {
  owner: string; detail?: TicketDetailsData; today: string; mutation: TicketMutation; onClose: () => void
  register: DraftRegistration; reload?: () => Promise<TicketDetailsData | undefined>; unavailable?: boolean
}) {
  const { t } = useTranslation()
  const [baseline, setBaseline] = useState(detail)
  const [discard, setDiscard] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [comparison, setComparison] = useState<TicketDetailsData>()
  const [compareError, setCompareError] = useState(false)
  const [contactCleared, setContactCleared] = useState(false)
  const { data: levels, error: levelsError, mutate: reloadLevels } = useSWR(`${ticketsUrl}/options/problem-levels`, loadProblemLevels)
  const need = t('serviceTickets.required')
  const form = useForm({
    initialValues: createValues(today, baseline),
    validateInputOnBlur: true,
    validate: {
      type: (value) => value === 'fault' ? null : need,
      title: (value) => value.trim().length > 120 || /[\r\n\u0085\u2028\u2029\0]/.test(value) ? t('serviceTickets.title_error') : null,
      description: (value) => normalizeTicketText(value).length > 4000 || value.includes('\0') ? t('serviceTickets.length_error', { max: 4000 }) : null,
      customerId: (value) => value ? null : need,
      startDate: (value) => !value ? need : !isBusinessDate(value) || value > today || (detail?.earliestFollowUpDate && value > detail.earliestFollowUpDate)
        ? t('serviceTickets.start_date_error') : null,
      faultHandling: {
        problemLevel: (value) => levels?.some((level) => level.value === value) ? null : need,
        productLineId: (value) => value ? null : need,
      },
    },
  })
  const dirty = JSON.stringify(normalized(form.values)) !== JSON.stringify(normalized(form.getInitialValues()))
  const draft = useTicketDraft(owner, detail ? `${detail.ticket.id}:edit` : 'create', dirty, form.values,
    () => `${form.values.title}\n${form.values.description}`, form.setValues, register)
  const locked = mutation.busy || Boolean(mutation.pending)
  const close = () => { if (!locked) { if (dirty) setDiscard(true); else onClose() } }
  const save = async () => {
    setConfirm(false)
    await mutation.submit({ method: baseline ? 'put' : 'post', url: baseline ? `${ticketsUrl}/${baseline.ticket.id}` : ticketsUrl,
      data: baseline ? normalized(form.values) : {
        customerId: form.values.customerId, contactId: form.values.contactId, type: form.values.type,
        startDate: form.values.startDate, faultHandling: form.values.faultHandling,
      }, etag: baseline?.etag, type: baseline ? 'ticket.update' : 'ticket.create' })
  }
  const submit = form.onSubmit((values) => {
    if (locked || unavailable || !levels) return
    if (detail && detail.followUpCount > 0 && (values.customerId !== baseline?.ticket.customerId || values.faultHandling.productLineId !== baseline.ticket.faultHandling.productLineId)) setConfirm(true)
    else void save()
  }, (errors) => form.getInputNode(Object.keys(errors)[0])?.focus())
  const serverError = (field: string) => mutation.error?.fieldErrors?.[field]?.[0] ? t('serviceTickets.check_field') : undefined
  const changeBaseline = (keep: boolean) => {
    if (!comparison) return
    const latest = createValues(today, comparison)
    setBaseline(comparison)
    form.setInitialValues(latest)
    if (!keep) form.setValues(latest)
    mutation.clearError()
    setComparison(undefined)
  }
  const levelOptions = levels ?? []
  return <>
    <TicketDialog title={t(detail ? 'serviceTickets.edit_ticket' : 'serviceTickets.add')} icon={detail ? mdiPencilOutline : mdiTicketOutline} opened onClose={close} size="xl"
      closeOnClickOutside={!locked} closeOnEscape={!locked} withCloseButton={!locked}>
      <Stack gap="sm">
        <MutationFeedback mutation={mutation} copyText={() => `${form.values.title}\n${form.values.description}`}
          onCompare={reload && (() => { setCompareError(false); void reload().then(setComparison).catch(() => setCompareError(true)) })} />
        {compareError && <Alert color="red">{t('serviceTickets.load_error')}</Alert>}
        {baseline && baseline.etag !== detail?.etag && !comparison && <Alert color="yellow">{t('serviceTickets.external_change')}</Alert>}
        {draft.banner}
        {levelsError && <TicketLoadError retry={() => void reloadLevels().catch(() => {})} />}
        <form onSubmit={submit} noValidate aria-busy={mutation.busy}>
          <Stack gap="sm">
            <Stack inert={locked || undefined}>
              {detail && <Text className={styles.editorMeta} size="sm"><strong>{detail.ticket.displayNumber}</strong> · {t('serviceTickets.edit_existing_note')}</Text>}
              <section aria-labelledby="ticket-issue-fields" className={styles.editorGroup}>
              <Text id="ticket-issue-fields" className={styles.formSectionTitle}>{t('serviceTickets.issue_fields')}</Text>
              <div className={styles.formGrid}>
              {detail && <TextInput className={styles.span} label={t('serviceTickets.title')} aria-label={t('serviceTickets.title')} description={`${form.values.title.length} / 120`}
                {...form.getInputProps('title')} error={form.errors.title || serverError('title')} onPaste={(event) => {
                  if (/[\r\n\u0085\u2028\u2029]/.test(event.clipboardData.getData('text'))) {
                    event.preventDefault()
                    form.setFieldError('title', t('serviceTickets.title_error'))
                  }
                }} />}
                <AppSelect label={t('serviceTickets.problem_level')} aria-label={t('serviceTickets.problem_level')} withAsterisk allowDeselect={false}
                  data={levelOptions} withScrollArea={false}
                  classNames={{ dropdown: styles.levelDropdown }} comboboxProps={{ width: 'max-content', position: 'bottom-start', middlewares: { flip: true, shift: { padding: 8, crossAxis: true } } }}
                  renderOption={({ option }) => {
                    const level = levelOptions.find(({ value }) => value === option.value)
                    return level && <TicketLevelLabel option={level} singleLine />
                  }}
                  {...form.getInputProps('faultHandling.problemLevel')} error={form.errors['faultHandling.problemLevel'] || serverError('faultHandling.problemLevel')} />
                <WorkDatePickerInput type="default" inDialog label={t('serviceTickets.start_date')} aria-label={t('serviceTickets.start_date')} required minDate="0001-01-02"
                  popoverProps={{ middlewares: { flip: true, shift: { padding: 8, crossAxis: true } } }}
                  maxDate={detail?.earliestFollowUpDate ?? today} {...form.getInputProps('startDate')} error={form.errors.startDate || serverError('startDate')} />
                {detail && <Textarea className={styles.span} label={t('serviceTickets.description')} minRows={3} description={`${form.values.description.length} / 4000`}
                  {...form.getInputProps('description')} error={form.errors.description || serverError('description')} />}
              </div></section>
              <section aria-labelledby="ticket-reference-fields" className={styles.editorGroup}>
              <Text id="ticket-reference-fields" className={styles.formSectionTitle}>{t('serviceTickets.reference_fields')}</Text>
              <div className={styles.formGrid}>
                <RemoteChoiceSelect url={`${ticketsUrl}/options/customers`} label={t('serviceTickets.customer')} value={form.values.customerId}
                  required error={form.errors.customerId || serverError('customerId')} onChange={(value) => {
                    if (value === form.values.customerId) return
                    if (form.values.contactId) setContactCleared(true)
                    form.setFieldValue('customerId', value); form.setFieldValue('contactId', null)
                  }} />
                <RemoteChoiceSelect key={form.values.customerId ?? 'none'} contacts label={t('serviceTickets.contact')}
                  url={form.values.customerId ? `${ticketsUrl}/options/contacts?customerId=${form.values.customerId}` : null}
                  value={form.values.contactId} onChange={(value) => { form.setFieldValue('contactId', value); setContactCleared(false) }}
                  error={serverError('contactId')} description={contactCleared ? t('serviceTickets.contact_cleared') : undefined} />
                <RemoteChoiceSelect url="/api/product-lines/options" label={t('serviceTickets.product_line')} required
                  value={form.values.faultHandling.productLineId} onChange={(value) => form.setFieldValue('faultHandling.productLineId', value)}
                  error={form.errors['faultHandling.productLineId'] || serverError('faultHandling.productLineId')} />
                <AppSelect label={t('serviceTickets.type')} aria-label={t('serviceTickets.type')} withAsterisk allowDeselect={false} data={[{ value: 'fault', label: t('serviceTickets.fault') }]}
                  {...form.getInputProps('type')} error={form.errors.type || serverError('type')} />
              </div></section>
            </Stack>
            <FormActions className={styles.dialogFooter} onCancel={close} cancelDisabled={locked} cancelLabel={t('common.modal.cancel')} submitLabel={t(detail ? 'serviceTickets.save_changes' : 'serviceTickets.save_start')}
              saving={mutation.busy} submitDisabled={locked || unavailable || !levels || Boolean(detail && !dirty)} />
          </Stack>
        </form>
      </Stack>
    </TicketDialog>
    <TicketDiscardDialog opened={discard} close={() => setDiscard(false)} discard={() => { draft.forget(); onClose() }} />
    <TicketDialog opened={confirm} icon={mdiAccountSwitchOutline} title={t('serviceTickets.confirm_references')} onClose={() => setConfirm(false)}>
      <Stack><Text>{t('serviceTickets.confirm_references_note')}</Text><Group justify="flex-end">
        <Button variant="default" onClick={() => setConfirm(false)}>{t('common.modal.cancel')}</Button>
        <Button onClick={() => void save()}>{t('serviceTickets.save_changes')}</Button>
      </Group></Stack>
    </TicketDialog>
    <TicketDialog icon={mdiCompare} opened={Boolean(comparison)} title={t('serviceTickets.compare')} onClose={() => setComparison(undefined)} size="xl">
      {comparison && <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          {[{ label: t('serviceTickets.your_input'), values: form.values }, { label: t('serviceTickets.latest_record'), values: createValues(today, comparison) }].map(({ label, values }) => <div key={label}>
            <Text fw={600}>{label}</Text><Text>{values.title} · {values.startDate}</Text><Text style={{ whiteSpace: 'pre-wrap' }}>{values.description}</Text>
            <Text size="sm">{[values.customerId, values.contactId, values.faultHandling.productLineId, values.faultHandling.problemLevel].filter(Boolean).join(' · ')}</Text>
          </div>)}
        </SimpleGrid>
        <Group>
          <Button variant="default" onClick={() => changeBaseline(false)}>{t('serviceTickets.load_latest')}</Button>
          <Button onClick={() => changeBaseline(true)}>{t('serviceTickets.keep_latest')}</Button>
        </Group>
      </Stack>}
    </TicketDialog>
  </>
}
