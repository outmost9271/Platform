import { Alert, Stack, Textarea } from '@mantine/core'
import { useForm } from '@mantine/form'
import axios from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { FormActions } from '@Components/ui/FormActions'
import { moduleMutationOptions } from '@Utils/ModuleApi'

export function TicketCompletionModal({
  url,
  requestToken,
  onClose,
  onSaved,
}: {
  url: string
  requestToken: string
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const form = useForm({
    initialValues: { completionDetails: '' },
    validate: { completionDetails: (value) => (value.trim() ? null : t('serviceTickets.required')) },
  })
  const close = () => {
    if (!saving) onClose()
  }
  return (
    <DraggableModal
      opened
      title={t('serviceTickets.complete')}
      onClose={close}
      closeOnClickOutside={!saving}
      closeOnEscape={!saving}
      withCloseButton={!saving}
    >
      <form
        aria-busy={saving}
        onSubmit={form.onSubmit(async ({ completionDetails }) => {
          if (saving) return
          setSaving(true)
          setError('')
          try {
            await axios.post(
              `${url}/complete`,
              { completionDetails: completionDetails.trim() },
              moduleMutationOptions(requestToken)
            )
            onSaved()
          } catch (failure) {
            setError(
              t(
                axios.isAxiosError(failure) && failure.response?.status === 409
                  ? 'serviceTickets.state_changed'
                  : 'customers.save_error'
              )
            )
          } finally {
            setSaving(false)
          }
        })}
      >
        <Stack inert={saving || undefined}>
          {error && (
            <Alert color="red" role="alert">
              {error}
            </Alert>
          )}
          <Textarea
            label={t('serviceTickets.completion_details')}
            required
            minRows={4}
            maxLength={4000}
            {...form.getInputProps('completionDetails')}
          />
          <FormActions
            onCancel={close}
            cancelLabel={t('common.modal.cancel')}
            submitLabel={t('serviceTickets.confirm_complete')}
            saving={saving}
          />
        </Stack>
      </form>
    </DraggableModal>
  )
}
