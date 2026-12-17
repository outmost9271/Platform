import { useForm, type FormErrors } from '@mantine/form'
import axios from 'axios'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isNotFoundError, isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { useDelayedFlag } from '@Shared/ui/PendingRegion'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { useCustomerResource } from '../hooks/useCustomerResource'
import { followUpContactsUrl, followUpDraft, followUpErrors, type FollowUpContact } from '../model/customerFollowUps'
import { addCustomerFollowUp } from '../public/followUps'
import { CustomerFollowUpFields } from '../public/CustomerFollowUpFields'

export function CustomerFollowUpEditor({ customerId, requestToken, onClose, onSaved, onRecheck }: {
  customerId: string
  requestToken: string
  onClose: () => void
  onSaved: () => void
  onRecheck: () => void
}) {
  const { t } = useTranslation()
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
      await addCustomerFollowUp(customerId, values, contacts.data ?? [], requestToken)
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
      <CustomerFollowUpFields form={form} contacts={contacts.data} loadingContacts={loadingContacts} notice={contacts.notice} />
    </RecordEditor>
  )
}
