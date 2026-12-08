import { Alert, Stack } from '@mantine/core'
import { useForm } from '@mantine/form'
import axios from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { DraggableModal } from '@Components/DraggableModal'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { moduleMutationOptions } from '@Utils/ModuleApi'
import { FaultHandlingFields } from './FaultHandlingFields'
import { RemoteChoiceSelect } from './RemoteChoiceSelect'
import { loadProblemLevels, ticketsUrl, type Ticket } from './serviceTicketsApi'
import { getTicketToday } from './ticketDates'

interface TicketFormValues {
  customerId: string | null
  contactId: string | null
  type: string
  startDate: string | null
  faultHandling: { problemLevel: string | null; productLineId: string | null }
}
type TicketEditorProps = { requestToken: string; onClose: () => void } & (
  { ticket: Ticket; onSaved: () => void } | { ticket?: undefined; onSaved: (ticket: Ticket) => void }
)

export function TicketEditorModal(props: TicketEditorProps) {
  const { requestToken, onClose, ticket } = props
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const {
    data: levels,
    error: levelsError,
    mutate: reloadLevels,
  } = useSWR(`${ticketsUrl}/options/problem-levels`, loadProblemLevels)
  const required = t('serviceTickets.required')
  const form = useForm<TicketFormValues>({
    initialValues: {
      customerId: ticket?.customerId ?? null,
      contactId: ticket?.contact?.id ?? null,
      type: ticket?.type ?? '',
      startDate: ticket?.startDate ?? getTicketToday(),
      faultHandling: {
        problemLevel: ticket?.faultHandling.problemLevel ?? null,
        productLineId: ticket?.faultHandling.productLineId ?? null,
      },
    },
    validate: {
      customerId: (value) => (value ? null : required),
      type: (value) => (value === 'fault' ? null : required),
      startDate: (value) => (!value ? required : value > getTicketToday() ? t('serviceTickets.future_date') : null),
      faultHandling: {
        problemLevel: (value, values) =>
          values.type !== 'fault' || levels?.some((level) => level.value === value) ? null : required,
        productLineId: (value, values) => (values.type !== 'fault' || value ? null : required),
      },
    },
  })
  const submit = form.onSubmit(async (values) => {
    if (saving || !levels) return
    setSaving(true)
    setSaveError('')
    try {
      if (props.ticket) {
        await axios.put(`${ticketsUrl}/${props.ticket.id}`, values, moduleMutationOptions(requestToken))
        props.onSaved()
      } else {
        const created = await axios.post<Ticket>(ticketsUrl, values, moduleMutationOptions(requestToken))
        props.onSaved(created.data)
      }
    } catch (error) {
      setSaveError(
        t(
          axios.isAxiosError(error) && [400, 409].includes(error.response?.status ?? 0)
            ? 'serviceTickets.selection_changed'
            : 'customers.save_error'
        )
      )
    } finally {
      setSaving(false)
    }
  })
  return (
    <DraggableModal
      title={t(ticket ? 'serviceTickets.edit_ticket' : 'serviceTickets.add')}
      opened
      onClose={() => {
        if (!saving) onClose()
      }}
      size="xl"
      closeOnClickOutside={!saving}
      closeOnEscape={!saving}
      withCloseButton={!saving}
    >
      <form onSubmit={submit} aria-busy={saving}>
        <Stack inert={saving || undefined}>
          {saveError && (
            <Alert color="red" role="alert">
              {saveError}
            </Alert>
          )}
          <RemoteChoiceSelect
            url={`${ticketsUrl}/options/customers`}
            label={t('serviceTickets.customer')}
            value={form.values.customerId}
            required
            error={form.errors.customerId}
            onChange={(value) => {
              form.setFieldValue('customerId', value)
              form.setFieldValue('contactId', null)
            }}
          />
          <RemoteChoiceSelect
            key={form.values.customerId ?? 'no-customer'}
            url={form.values.customerId ? `${ticketsUrl}/options/contacts?customerId=${form.values.customerId}` : null}
            label={t('serviceTickets.contact')}
            value={form.values.contactId}
            contacts
            error={form.errors.contactId}
            onChange={(value) => form.setFieldValue('contactId', value)}
          />
          <AppSelect
            label={t('serviceTickets.type')}
            aria-label={t('serviceTickets.type')}
            required
            allowDeselect={false}
            placeholder={t('serviceTickets.select')}
            data={[{ value: 'fault', label: t('serviceTickets.fault') }]}
            {...form.getInputProps('type')}
          />
          {form.values.type === 'fault' && (
            <FaultHandlingFields
              value={form.values.faultHandling}
              onChange={(field, value) => form.setFieldValue(`faultHandling.${field}`, value)}
              errors={{
                problemLevel: form.errors['faultHandling.problemLevel'],
                productLineId: form.errors['faultHandling.productLineId'],
              }}
              levels={levels ?? []}
              loadError={Boolean(levelsError)}
              onRetry={() => void reloadLevels().catch(() => {})}
            />
          )}
          <WorkDatePickerInput
            inDialog
            label={t('serviceTickets.start_date')}
            aria-label={t('serviceTickets.start_date')}
            required
            maxDate={getTicketToday()}
            {...form.getInputProps('startDate')}
          />
          <FormActions
            onCancel={onClose}
            cancelLabel={t('common.modal.cancel')}
            submitLabel={t(ticket ? 'serviceTickets.save_changes' : 'serviceTickets.save_start')}
            saving={saving}
            submitDisabled={!levels}
          />
        </Stack>
      </form>
    </DraggableModal>
  )
}
