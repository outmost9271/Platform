import { Alert, Button, Checkbox, Group, Radio, Stack, Textarea } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { loadModule, moduleMutationOptions } from '@Utils/ModuleApi'
import type { FollowUp } from './serviceTicketsApi'
import { getTicketToday } from './ticketDates'

interface FollowUpValues {
  content: string
  followUpDate: string | null
  timeSlots: string[]
  handlingMethod: string
  travelHours: number | null
}
export function TicketFollowUpForm({
  url,
  requestToken,
  onSaved,
  item,
  onCancel,
  onSavingChange,
}: {
  url: string
  requestToken: string
  onSaved: () => void
  item?: FollowUp
  onCancel?: () => void
  onSavingChange?: (saving: boolean) => void
}) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)
  const [saveError, setSaveError] = useState('')
  const { data: dates, error: datesError, mutate: refreshDates } = useSWR(`${url}/dates`, loadModule<string[]>)
  const submittedDates = dates?.filter((date) => date !== item?.followUpDate)
  const form = useForm<FollowUpValues>({
    initialValues: item
      ? {
          content: item.content,
          followUpDate: item.followUpDate,
          timeSlots: item.timeSlots,
          handlingMethod: item.handlingMethod,
          travelHours: item.travelHours,
        }
      : { content: '', followUpDate: getTicketToday(), timeSlots: [], handlingMethod: '', travelHours: 2 },
    validate: {
      content: (value) => (value.trim() ? null : t('serviceTickets.follow_up_required')),
      followUpDate: (value) => {
        if (!value) return t('serviceTickets.required')
        if (value > getTicketToday()) return t('serviceTickets.future_date')
        return submittedDates?.includes(value) ? t('serviceTickets.duplicate_date') : null
      },
      timeSlots: (value) =>
        value.length > 0 && value.every((slot) => ['morning', 'afternoon', 'evening'].includes(slot))
          ? null
          : t('serviceTickets.choose_slots'),
      handlingMethod: (value) => (['remote', 'on_site'].includes(value) ? null : t('serviceTickets.required')),
      travelHours: (value, values) =>
        values.handlingMethod !== 'on_site' || (Number.isInteger(value) && value !== null && value >= 1 && value <= 24)
          ? null
          : t('serviceTickets.travel_error'),
    },
  })
  const submit = async (values: FollowUpValues) => {
    if (submitting.current) return
    submitting.current = true
    setSaving(true)
    onSavingChange?.(true)
    setSaveError('')
    const payload = {
      ...values,
      content: values.content.trim(),
      travelHours: values.handlingMethod === 'on_site' ? values.travelHours : null,
    }
    try {
      if (item) {
        await axios.put(`${url}/${item.id}`, payload, moduleMutationOptions(requestToken))
      } else {
        await axios.post(url, payload, moduleMutationOptions(requestToken))
        form.setInitialValues({ ...form.getInitialValues(), followUpDate: getTicketToday() })
        form.reset()
      }
      notifications.show({ message: t('serviceTickets.follow_up_saved'), color: 'teal' })
      void refreshDates().catch(() => {})
      onSaved()
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 409) {
        const updated = await refreshDates().catch(() => undefined)
        const duplicate =
          values.followUpDate && values.followUpDate !== item?.followUpDate && updated?.includes(values.followUpDate)
        setSaveError(t(duplicate ? 'serviceTickets.duplicate_date' : 'serviceTickets.state_changed'))
      } else setSaveError(t('customers.save_error'))
    } finally {
      submitting.current = false
      setSaving(false)
      onSavingChange?.(false)
    }
  }
  return (
    <form onSubmit={(event) => void form.onSubmit(submit)(event)} aria-busy={saving}>
      <Stack inert={saving || undefined} gap="sm">
        {saveError && (
          <Alert color="red" role="alert">
            {saveError}
          </Alert>
        )}
        {datesError && (
          <Alert color="red">
            {t('serviceTickets.dates_error')}
            <Button variant="subtle" onClick={() => void refreshDates().catch(() => {})}>
              {t('customers.retry')}
            </Button>
          </Alert>
        )}
        <WorkDatePickerInput
          inDialog={Boolean(item)}
          submittedDates={submittedDates ?? []}
          submittedLabel={(date) => t('serviceTickets.has_follow_up', { date })}
          excludeSubmittedDates
          label={t('serviceTickets.follow_up_date')}
          aria-label={t('serviceTickets.follow_up_date')}
          required
          maxDate={getTicketToday()}
          {...form.getInputProps('followUpDate')}
          error={
            form.errors.followUpDate ||
            (form.values.followUpDate && submittedDates?.includes(form.values.followUpDate)
              ? t('serviceTickets.duplicate_date')
              : undefined)
          }
          popoverProps={{
            onOpen: () => {
              void refreshDates().catch(() => {})
            },
          }}
        />
        <Checkbox.Group label={t('serviceTickets.time_slots')} required {...form.getInputProps('timeSlots')}>
          <Group mt="xs">
            <Checkbox value="morning" label={t('serviceTickets.morning')} />
            <Checkbox value="afternoon" label={t('serviceTickets.afternoon')} />
            <Checkbox value="evening" label={t('serviceTickets.evening')} />
          </Group>
        </Checkbox.Group>
        <Radio.Group
          label={t('serviceTickets.handling_method')}
          required
          value={form.values.handlingMethod}
          error={form.errors.handlingMethod}
          onChange={(value) => {
            form.setFieldValue('handlingMethod', value)
            form.setFieldValue('travelHours', value === 'on_site' ? 2 : null)
          }}
        >
          <Group mt="xs">
            <Radio value="remote" label={t('serviceTickets.remote')} />
            <Radio value="on_site" label={t('serviceTickets.on_site')} />
          </Group>
        </Radio.Group>
        {form.values.handlingMethod === 'on_site' && (
          <AppSelect
            required
            label={t('serviceTickets.travel_hours')}
            aria-label={t('serviceTickets.travel_hours')}
            allowDeselect={false}
            data={Array.from({ length: 24 }, (_, i) => ({
              value: String(i + 1),
              label: t('serviceTickets.hours', { count: i + 1 }),
            }))}
            value={form.values.travelHours === null ? null : String(form.values.travelHours)}
            onChange={(value) => form.setFieldValue('travelHours', value === null ? null : Number(value))}
            error={form.errors.travelHours}
            maxDropdownHeight={260}
          />
        )}
        <Textarea
          required
          label={t('serviceTickets.follow_up_content')}
          maxLength={4000}
          minRows={4}
          {...form.getInputProps('content')}
        />
        {onCancel ? (
          <FormActions
            onCancel={onCancel}
            cancelLabel={t('common.modal.cancel')}
            submitLabel={t('serviceTickets.save_changes')}
            saving={saving}
            submitDisabled={Boolean(form.values.followUpDate && submittedDates?.includes(form.values.followUpDate))}
          />
        ) : (
          <Button
            type="submit"
            loading={saving}
            disabled={Boolean(form.values.followUpDate && submittedDates?.includes(form.values.followUpDate))}
            style={{ alignSelf: 'flex-end' }}
          >
            {t('serviceTickets.add_follow_up')}
          </Button>
        )}
      </Stack>
    </form>
  )
}
