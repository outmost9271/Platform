import { Grid, Text, Textarea } from '@mantine/core'
import { useForm, type FormErrors } from '@mantine/form'
import axios from 'axios'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isNotFoundError, isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { AppSelect } from '@Shared/ui/AppSelect'
import { useDelayedFlag } from '@Shared/ui/PendingRegion'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { csrfOptions } from '../api/customerModulesApi'
import { useCustomerResource } from '../hooks/useCustomerResource'
import {
  followUpContactsUrl, followUpDraft, followUpErrors, followUpMethods, followUpPayload, followUpsUrl, followUpTextLimit,
  type CustomerFollowUp, type FollowUpContact,
} from '../model/customerFollowUps'

export function CustomerFollowUpEditor({ customerId, requestToken, onClose, onSaved, onRecheck }: {
  customerId: string
  requestToken: string
  onClose: () => void
  onSaved: () => void
  onRecheck: () => void
}) {
  const { t, i18n } = useTranslation()
  const [initialValues] = useState(followUpDraft)
  const [error, setError] = useState('')
  const writing = useRef(false)
  const contacts = useCustomerResource(followUpContactsUrl(customerId), loadModule<FollowUpContact[]>, {
    customerId,
    pageState: (people) => people.length ? 'ready' : 'empty',
  })
  const loadingContacts = useDelayedFlag(contacts.phase === 'pending')
  useEffect(() => {
    if (contacts.unavailable) onRecheck()
  }, [contacts.unavailable, onRecheck])
  const form = useForm({
    name: 'customer-follow-up',
    initialValues,
    validate: (values) => followUpErrors(values, contacts.data, t),
  })
  const submit = async (values: typeof initialValues) => {
    if (writing.current) return
    if (!requestToken || contacts.unavailable) {
      setError(t('customers.save_error'))
      if (contacts.unavailable) void contacts.mutate()
      return
    }
    writing.current = true
    setError('')
    try {
      await axios.post<CustomerFollowUp>(followUpsUrl(customerId), followUpPayload(values), csrfOptions(requestToken))
    } catch (reason) {
      if (values.contactId && axios.isAxiosError(reason) && reason.response?.status === 400) {
        // A concurrent deletion can invalidate a contact between the last read and submission.
        const people = await contacts.mutate().catch(() => undefined)
        if (people && !people.some((person) => person.id === values.contactId)) {
          form.setFieldValue('contactId', null)
          form.setFieldError('contactId', t('customerModules.follow_up.invalid_contact'))
          return
        }
      }
      setError(t(isNotFoundError(reason) ? 'customerModules.missing' : 'customers.save_error'))
      if (isResourceUnavailable(reason)) {
        void contacts.mutate()
        onRecheck()
      }
      return
    } finally {
      writing.current = false
    }
    onSaved()
  }
  const invalid = (errors: FormErrors) => {
    // The selected contact may have been removed while this form was open.
    if (errors.contactId) {
      form.setFieldValue('contactId', null)
      form.setFieldError('contactId', errors.contactId)
    }
    form.getInputNode(Object.keys(errors)[0])?.focus()
  }
  const clearButton = (label: string) => ({
    'aria-hidden': false, tabIndex: 0, 'aria-label': `${t('common.button.clear')}：${label}`,
  })
  return (
    <RecordEditor
      opened
      recordParam={['customer', 'tab', 'drill', 'from', 'to']}
      title={t('customerModules.follow_up.add')}
      onClose={onClose}
      saving={form.submitting}
      isDirty={form.isDirty}
      error={error}
      onSubmit={(event) => {
        if (writing.current) return event.preventDefault()
        form.onSubmit(submit, invalid)(event)
      }}
    >
      <Grid columns={24}>
        <Grid.Col span={9}>
          <WorkDatePickerInput
            inDialog required label={t('customerModules.follow_up.date')}
            valueFormatter={i18n.language.startsWith('zh') ? undefined : ({ date }) => String(date ?? '')}
            {...form.getInputProps('date')}
          />
        </Grid.Col>
        <Grid.Col span={9}>
          <AppSelect
            label={t('customerModules.follow_up.contact')}
            searchable clearable
            clearButtonProps={clearButton(t('customerModules.follow_up.contact'))}
            disabled={!contacts.data?.length && !form.values.contactId}
            aria-busy={contacts.phase === 'pending'}
            placeholder={loadingContacts ? t('customerModules.follow_up.loading_contacts')
              : contacts.data?.length === 0 ? t('customerModules.empty_contacts') : t('customerModules.follow_up.choose_contact')}
            nothingFoundMessage={t('customerModules.follow_up.no_match')}
            renderOption={({ option }) => <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{option.label}</Text>}
            data={contacts.data?.map(({ id, name, position }) => ({ value: id, label: position ? `${name} · ${position}` : name })) ?? []}
            {...form.getInputProps('contactId')}
          />
        </Grid.Col>
        <Grid.Col span={6}>
          <AppSelect
            label={t('customerModules.follow_up.method')}
            clearable clearButtonProps={clearButton(t('customerModules.follow_up.method'))}
            placeholder={t('customerModules.follow_up.optional')}
            data={followUpMethods.map((value) => ({ value, label: t(`customerModules.follow_up.methods.${value}`) }))}
            {...form.getInputProps('method')}
          />
        </Grid.Col>
      </Grid>
      {contacts.notice}
      <Textarea
        data-autofocus required autosize minRows={4} maxRows={10} maxLength={followUpTextLimit}
        label={t('customerModules.follow_up.content')} {...form.getInputProps('content')}
      />
      <Textarea
        autosize minRows={2} maxRows={6} maxLength={followUpTextLimit}
        label={t('customerModules.follow_up.next_plan')} placeholder={t('customerModules.follow_up.optional')}
        {...form.getInputProps('nextPlan')}
      />
    </RecordEditor>
  )
}
