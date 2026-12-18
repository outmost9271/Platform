import { useForm, type FormErrors } from '@mantine/form'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSWRConfig } from 'swr'
import { isForbiddenError, isHttpStatus, isNotFoundError, isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { useDelayedFlag } from '@Shared/ui/PendingRegion'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { customerUrl } from '../api/customersApi'
import { useCustomerResource } from '../hooks/useCustomerResource'
import { followUpContactsUrl, followUpDraft, followUpErrors, type FollowUpContact, type FollowUpOptions } from '../model/customerFollowUps'
import { addCustomerFollowUp } from '../public/followUps'
import { CustomerFollowUpFields } from '../public/CustomerFollowUpFields'

export function CustomerFollowUpEditor({ customerId, requestToken, channels, onClose, onSaved, onRecheck }: {
  customerId: string
  requestToken: string
  channels: FollowUpOptions['channels']
  onClose: () => void
  onSaved: () => void
  onRecheck: () => void
}) {
  const { t } = useTranslation()
  const { mutate } = useSWRConfig()
  const [initialValues] = useState(followUpDraft)
  const [error, setError] = useState('')
  const writing = useRef(false)
  const form = useForm({
    name: 'customer-follow-up',
    initialValues,
    validate: (values): FormErrors => followUpErrors(values, { contacts: contacts.data, channels }, t),
  })
  const needsContacts = form.values.followUpType === 'keyContactBreakthrough'
  const contacts = useCustomerResource(needsContacts ? followUpContactsUrl(customerId) : null, loadModule<FollowUpContact[]>, {
    customerId,
    pageState: (people) => people.length ? 'ready' : 'empty',
  })
  const loadingContacts = useDelayedFlag(needsContacts && contacts.phase === 'pending')
  useEffect(() => {
    if (contacts.unavailable) onRecheck()
  }, [contacts.unavailable, onRecheck])
  const submit = async (values: typeof initialValues) => {
    if (writing.current || !requestToken) return
    writing.current = true
    setError('')
    try {
      await addCustomerFollowUp(customerId, values, { contacts: contacts.data, channels }, requestToken)
    } catch (reason) {
      // Recheck the relevant source on concurrent deletion, unlink or access loss. Never replay the append.
      if (isHttpStatus(reason, 400) || isResourceUnavailable(reason)) {
        if (needsContacts) void contacts.mutate()
        if (!needsContacts || isResourceUnavailable(reason)) void mutate(customerUrl(customerId))
        if (isResourceUnavailable(reason)) onRecheck()
      }
      setError(t(isNotFoundError(reason) ? 'customerModules.missing'
        : isForbiddenError(reason) ? 'customers.forbidden' : 'customers.save_error'))
      return
    } finally {
      writing.current = false
    }
    onSaved()
  }
  return (
    <RecordEditor
      opened
      recordParam={['customer', 'tab', 'drill', 'from', 'to']}
      title={t('customerModules.follow_up.add')}
      onClose={onClose}
      saving={form.submitting}
      submitDisabled={!requestToken || (needsContacts && !contacts.data?.length)}
      isDirty={form.isDirty}
      error={error}
      onSubmit={(event) => {
        if (writing.current) return event.preventDefault()
        form.onSubmit(submit, (errors) => form.getInputNode(Object.keys(errors)[0])?.focus())(event)
      }}
    >
      <CustomerFollowUpFields form={form} channels={channels} contacts={contacts.data} loadingContacts={loadingContacts} notice={contacts.notice} />
    </RecordEditor>
  )
}
