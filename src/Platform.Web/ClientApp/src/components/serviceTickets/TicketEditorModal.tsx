import { Alert, Button, Group, Stack, Text, VisuallyHidden } from '@mantine/core'
import { useForm } from '@mantine/form'
import { mdiAccountSwitchOutline, mdiPencilOutline, mdiTicketConfirmationOutline } from '@mdi/js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { TicketDialog } from './TicketVisuals'
import styles from './TicketWorkspace.module.css'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { TicketLevel, TicketLevelLabel } from './TicketPresentation'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { choiceName, type Choice, RemoteChoiceSelect } from './RemoteChoiceSelect'
import { type ComparisonRow, TicketComparison } from './TicketComparison'
import { MutationFeedback, TicketDiscardDialog, TicketLoadError } from './TicketFeedback'
import { loadProblemLevels, productLineOptionsUrl, type Ticket, type TicketDetailsData, ticketsUrl } from './serviceTicketsApi'
import { isBusinessDate } from './ticketFilters'
import { type DraftRegistration, useTicketDraft } from './useTicketDraft'
import { useTicketFormFocus } from './useTicketFormFocus'
import type { TicketMutation } from './useTicketMutation'

const createValues = (today: string, detail?: TicketDetailsData) => ({
  customerId: detail?.ticket.customerId ?? null as string | null,
  contactId: detail?.ticket.contact?.id ?? null as string | null,
  type: detail?.ticket.type ?? null as string | null,
  startDate: detail?.ticket.startDate ?? today as string | null,
  faultHandling: {
    problemLevel: detail?.ticket.faultHandling.problemLevel ?? null as string | null,
    productLineId: detail?.ticket.faultHandling.productLineId ?? null as string | null,
  },
})

const references = (ticket: Ticket) => ({
  customer: { id: ticket.customerId, displayName: ticket.customerName, fullName: ticket.customerFullName },
  contact: ticket.contact,
  product: { id: ticket.faultHandling.productLineId, name: ticket.faultHandling.productLineName },
})

function referenceLabel(item: Choice) {
  const name = choiceName(item)
  return item.fullName && item.fullName !== name ? `${name}\n${item.fullName}` : name
}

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
  const [customer, setCustomer] = useState<Choice>()
  const [contact, setContact] = useState<Choice>()
  const [product, setProduct] = useState<Choice>()
  const { data: levels, error: levelsError, mutate: reloadLevels } = useSWR(`${ticketsUrl}/options/problem-levels`, loadProblemLevels)
  const { formRef, focusInvalid } = useTicketFormFocus(mutation.error?.fieldErrors)
  const need = t('serviceTickets.required')
  const form = useForm({
    initialValues: createValues(today, baseline),
    validateInputOnBlur: true,
    validate: {
      customerId: (value) => value ? null : need,
      type: (value) => value === 'fault' ? null : need,
      startDate: (value) => !value ? need : !isBusinessDate(value) || value > today || (detail?.earliestFollowUpDate && value > detail.earliestFollowUpDate)
        ? t('serviceTickets.start_date_error') : null,
      faultHandling: {
        productLineId: (value, values) => values.type !== 'fault' || value ? null : need,
        problemLevel: (value, values) => values.type !== 'fault' || levels?.some((level) => level.value === value) ? null : need,
      },
    },
  })
  const hasFaultHandling = form.values.type === 'fault'
  const dirty = JSON.stringify(form.values) !== JSON.stringify(form.getInitialValues())
  const draft = useTicketDraft(owner, detail ? `${detail.ticket.id}:edit` : 'create', dirty, form.values,
    () => '', form.setValues, register)
  const locked = mutation.busy || Boolean(mutation.pending)
  const close = () => { if (!locked) { if (dirty) setDiscard(true); else onClose() } }
  const save = async () => {
    setConfirm(false)
    await mutation.submit({ method: baseline ? 'put' : 'post', url: baseline ? `${ticketsUrl}/${baseline.ticket.id}` : ticketsUrl,
      data: form.values, etag: baseline?.etag, type: baseline ? 'ticket.update' : 'ticket.create' })
  }
  const submit = form.onSubmit((values) => {
    if (locked || unavailable || (hasFaultHandling && !levels)) return
    if (detail && detail.followUpCount > 0 && (values.customerId !== baseline?.ticket.customerId || values.faultHandling.productLineId !== baseline.ticket.faultHandling.productLineId)) setConfirm(true)
    else void save()
  }, focusInvalid)
  const fieldProps = (path: string) => {
    const { value, error, ...input } = form.getInputProps(path)
    return { ...input, value, error: error || (mutation.error?.fieldErrors?.[path]?.[0] ? t('serviceTickets.check_field') : undefined) }
  }
  const changeBaseline = (keep: boolean) => {
    if (!comparison) return
    const latest = createValues(today, comparison)
    setBaseline(comparison)
    form.setInitialValues(latest)
    if (!keep) { form.setValues(latest); setContactCleared(false) }
    mutation.clearError()
    setComparison(undefined)
  }
  const comparisonRows = (latest: Ticket): ComparisonRow[] => {
    const values = form.values
    const original = baseline && references(baseline.ticket)
    const current = references(latest)
    const reference = (field: string, id: string | null, selected: Choice | undefined, previous: Choice | null | undefined, saved: Choice | null): ComparisonRow => {
      // Names describe the linked record; only a different link changes the submitted value.
      const choice = [saved, selected, previous].find((item) => item?.id === id)
      const mine = choice ? referenceLabel(choice) : t(id ? 'serviceTickets.name_unavailable' : 'serviceTickets.no_contact')
      const theirs = saved ? referenceLabel(saved) : t('serviceTickets.no_contact')
      const changed = id !== (saved?.id ?? null)
      if (changed && choice && saved && mine === theirs) {
        const length = choice.id.slice(-8) === saved.id.slice(-8) ? choice.id.length : 8
        return { field, changed, mine: `${mine} · #${choice.id.slice(-length)}`, latest: `${theirs} · #${saved.id.slice(-length)}` }
      }
      return { field, mine, latest: theirs, changed }
    }
    const level = (value: string | null) => value && levels?.some((option) => option.value === value)
      ? <TicketLevel value={value} levels={levels} /> : t('serviceTickets.name_unavailable')
    return [
      reference(t('serviceTickets.customer'), values.customerId, customer, original?.customer, current.customer),
      reference(t('serviceTickets.contact'), values.contactId, contact, original?.contact, current.contact),
      { field: t('serviceTickets.type'), mine: t(`serviceTickets.${values.type}`), latest: t(`serviceTickets.${latest.type}`), changed: values.type !== latest.type },
      { field: t('serviceTickets.start_time'), mine: values.startDate, latest: latest.startDate, changed: values.startDate !== latest.startDate },
      reference(t('serviceTickets.product_line'), values.faultHandling.productLineId, product, original?.product, current.product),
      { field: t('serviceTickets.problem_type'), mine: level(values.faultHandling.problemLevel), latest: level(latest.faultHandling.problemLevel),
        changed: values.faultHandling.problemLevel !== latest.faultHandling.problemLevel },
    ]
  }
  const levelOptions = levels ?? []
  return <>
    <TicketDialog title={t(detail ? 'serviceTickets.edit_ticket' : 'serviceTickets.add')} icon={detail ? mdiPencilOutline : mdiTicketConfirmationOutline} opened onClose={close} size="xl" appearance="form"
      closeOnClickOutside={!locked} closeOnEscape={!locked} withCloseButton={!locked}>
      <Stack gap="sm">
        <MutationFeedback mutation={mutation}
          onCompare={reload && (() => { setCompareError(false); void reload().then((fresh) => fresh ? setComparison(fresh) : setCompareError(true)).catch(() => setCompareError(true)) })} />
        {compareError && <Alert color="red">{t('serviceTickets.load_error')}</Alert>}
        {baseline && baseline.etag !== detail?.etag && !comparison && <Alert color="yellow">{t('serviceTickets.external_change')}</Alert>}
        {draft.banner}
        <form ref={formRef} onSubmit={submit} noValidate aria-busy={mutation.busy}>
          <Stack gap="sm">
            <Stack inert={locked || undefined}>
              {detail && <Text className={styles.editorMeta} size="sm"><strong>{detail.ticket.displayNumber}</strong> · {t('serviceTickets.edit_existing_note')}</Text>}
              <section aria-labelledby="ticket-base-fields" className={styles.editorGroup}>
              <VisuallyHidden id="ticket-base-fields">{t('serviceTickets.base_fields')}</VisuallyHidden>
              <div className={styles.formGrid}>
                <RemoteChoiceSelect url={`${ticketsUrl}/options/customers`} label={t('serviceTickets.customer')} required onResolved={setCustomer}
                  {...fieldProps('customerId')} onChange={(value) => {
                    if (value === form.values.customerId) return
                    if (form.values.contactId) setContactCleared(true)
                    form.setFieldValue('customerId', value); form.setFieldValue('contactId', null)
                  }} />
                <RemoteChoiceSelect key={form.values.customerId ?? 'none'} contacts label={t('serviceTickets.contact')} onResolved={setContact}
                  url={form.values.customerId ? `${ticketsUrl}/options/contacts?customerId=${form.values.customerId}` : null}
                  {...fieldProps('contactId')} onChange={(value) => { form.setFieldValue('contactId', value); setContactCleared(false) }}
                  description={contactCleared ? t('serviceTickets.contact_cleared') : undefined} />
                <AppSelect label={t('serviceTickets.type')} aria-label={t('serviceTickets.type')} required aria-required allowDeselect={false}
                  data={[{ value: 'fault', label: t('serviceTickets.fault') }]} {...fieldProps('type')} />
                <WorkDatePickerInput type="default" inDialog label={t('serviceTickets.start_time')} aria-label={t('serviceTickets.start_time')} required minDate="0001-01-02"
                  popoverProps={{ middlewares: { flip: true, shift: { padding: 8, crossAxis: true } } }}
                  maxDate={detail?.earliestFollowUpDate ?? today} {...fieldProps('startDate')} />
              </div></section>
              {hasFaultHandling && <section aria-labelledby="ticket-fault-fields" className={styles.editorGroup}>
              <VisuallyHidden id="ticket-fault-fields">{t('serviceTickets.fault')}</VisuallyHidden>
              <div className={styles.formGrid}>
                <RemoteChoiceSelect url={productLineOptionsUrl} label={t('serviceTickets.product_line')} required onResolved={setProduct}
                  {...fieldProps('faultHandling.productLineId')} />
                <AppSelect label={t('serviceTickets.problem_type')} aria-label={t('serviceTickets.problem_type')} required aria-required allowDeselect={false}
                  data={levelOptions} withScrollArea={false}
                  classNames={{ dropdown: styles.levelDropdown }} comboboxProps={{ width: 'max-content', position: 'bottom-start', middlewares: { flip: true, shift: { padding: 8, crossAxis: true } } }}
                  renderOption={({ option }) => {
                    const level = levelOptions.find(({ value }) => value === option.value)
                    return level && <TicketLevelLabel option={level} singleLine />
                  }}
                  {...fieldProps('faultHandling.problemLevel')} />
              </div>
              {levelsError && <TicketLoadError retry={() => void reloadLevels().catch(() => {})} />}
              </section>}
            </Stack>
            <FormActions onCancel={close} cancelDisabled={locked} cancelLabel={t('common.modal.cancel')} submitLabel={t(detail ? 'serviceTickets.save_changes' : 'serviceTickets.save_start')}
              saving={mutation.busy} submitDisabled={locked || unavailable || (hasFaultHandling && !levels) || Boolean(detail && !dirty)} />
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
    <TicketComparison rows={comparison && comparisonRows(comparison.ticket)} onClose={() => setComparison(undefined)} changeBaseline={changeBaseline} />
  </>
}
