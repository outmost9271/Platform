import { useForm, type FormErrors } from '@mantine/form'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSWRConfig } from 'swr'
import { isForbiddenError, isHttpStatus, isNotFoundError, isResourceUnavailable } from '@Shared/api/httpError'
import { useDelayedFlag } from '@Shared/ui/PendingRegion'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import type { CustomerDetailsData } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'
import { useCustomerResource } from '../hooks/useCustomerResource'
import { followUpContactsUrl, followUpDraft, followUpErrors, hasFollowUpChoices, linkedFollowUpOptions } from '../model/customerFollowUps'
import { addCustomerFollowUp, loadFollowUpOptions } from '../public/followUps'
import { CustomerFollowUpFields } from '../public/CustomerFollowUpFields'

export function CustomerFollowUpEditor({ customerId, requestToken, channels, onClose, onSaved, onRecheck }: {
  customerId: string
  requestToken: string
  channels: CustomerDetailsData['channels']
  onClose: () => void
  onSaved: (hasChannels: boolean) => void
  onRecheck: () => void
}) {
  const { t } = useTranslation()
  const { mutate } = useSWRConfig()
  const [initialValues] = useState(followUpDraft)
  const [error, setError] = useState('')
  const writing = useRef(false)
  const [confirmed, setConfirmed] = useState(false)
  const form = useForm({
    name: 'customer-follow-up',
    initialValues,
    validate: (values): FormErrors => followUpErrors(values, options, t),
  })
  const type = form.values.followUpType
  const contacts = useCustomerResource(type ? followUpContactsUrl(customerId) : null, loadFollowUpOptions, {
    customerId,
    pageState: () => 'ready',
    onSuccess: (fresh) => {
      setConfirmed(true)
      if (channels && fresh.channels === null) {
        void mutate<CustomerDetailsData>(customerUrl(customerId), (current) => current && { ...current, channels: null })
      }
    },
  })
  // Reopening the editor must not expose cached names or accept a selection before access is confirmed.
  const options = confirmed && contacts.data && contacts.phase !== 'stale'
    ? linkedFollowUpOptions(customerId, contacts.data, channels) : undefined
  const loadingContacts = useDelayedFlag(!!type && !options && contacts.isValidating)
  const disabled = !requestToken || !hasFollowUpChoices(type, options)
  useEffect(() => {
    if (contacts.unavailable) onRecheck()
  }, [contacts.unavailable, onRecheck])
  // These contact lists are scoped to the open editor, not a reusable channel directory.
  useEffect(() => () => {
    void mutate(followUpContactsUrl(customerId), undefined, { revalidate: false })
  }, [customerId, mutate])
  const submit = async (values: typeof initialValues) => {
    if (writing.current || disabled || !options) return
    writing.current = true
    setError('')
    try {
      await addCustomerFollowUp(customerId, values, options, requestToken)
    } catch (reason) {
      // Recheck the relevant source on concurrent deletion, unlink or access loss. Never replay the append.
      if (isHttpStatus(reason, 400) || isResourceUnavailable(reason)) {
        setConfirmed(false)
        void contacts.mutate()
        if (type === 'opportunitySource' || isResourceUnavailable(reason)) void mutate(customerUrl(customerId))
        if (isResourceUnavailable(reason)) onRecheck()
      }
      setError(t(isNotFoundError(reason) ? 'customerModules.missing'
        : isForbiddenError(reason) ? 'customers.forbidden' : 'customers.save_error'))
      return
    } finally {
      writing.current = false
    }
    onSaved(values.followUpType === 'opportunitySource' && values.channelIds.length > 0)
  }
  return (
    <RecordEditor
      opened
      recordParam={['customer', 'tab', 'drill', 'from', 'to']}
      title={t('customerModules.follow_up.add')}
      onClose={onClose}
      saving={form.submitting}
      submitDisabled={disabled}
      isDirty={form.isDirty}
      error={error}
      onSubmit={(event) => {
        if (writing.current) return event.preventDefault()
        form.onSubmit(submit, (errors) => form.getInputNode(Object.keys(errors)[0])?.focus())(event)
      }}
    >
      <CustomerFollowUpFields form={form} options={options} loadingContacts={loadingContacts} notice={contacts.notice} />
    </RecordEditor>
  )
}
