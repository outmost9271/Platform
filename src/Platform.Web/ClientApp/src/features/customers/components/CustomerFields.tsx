import { Text, TextInput } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import axios from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AppSelect } from '@Shared/ui/AppSelect'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { csrfOptions } from '../api/customerModulesApi'
import {
  createCustomer,
  customerUrl,
  registrationStatuses,
  updateCustomerBase,
  type Customer,
  type CustomerBase,
} from '../api/customersApi'
import { useCustomerCache } from '../hooks/useCustomerCache'
import { renderCustomerStatusOption } from './CustomerStatus'

type Target = { mode: 'create' } | { mode: 'base' | 'alias'; customer: Customer }

export function useCustomerForm() {
  const { t } = useTranslation()
  const [opened, setOpened] = useState(false)
  const [target, setTarget] = useState<Target>({ mode: 'create' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const alias = target.mode === 'alias'
  const form = useForm<CustomerBase & { shortName: string }>({
    initialValues: { fullName: '', registrationStatus: 'normal', shortName: '' },
    validate: {
      fullName: (value) => (!alias && (!value.trim() || value.length > 200) ? t('customers.name_error') : null),
      registrationStatus: (value) =>
        !alias && !registrationStatuses.includes(value) ? t('customers.status_error') : null,
      shortName: (value) => (alias && value.length > 100 ? t('customers.short_name_error') : null),
    },
  })
  // Keep the same fields and title through the closing transition. A new session always resets them.
  const open = (next: Target) => {
    const customer = next.mode === 'create' ? undefined : next.customer
    form.setInitialValues({
      fullName: customer?.fullName ?? '',
      registrationStatus: customer?.registrationStatus ?? 'normal',
      shortName: customer?.shortName ?? '',
    })
    form.reset()
    setTarget(next)
    setError('')
    setOpened(true)
  }
  return { form, target, opened, open, close: () => setOpened(false), error, setError, saving, setSaving }
}

/** Creation, base edits and alias edits have distinct field boundaries, even during polling. */
export function CustomerFields({
  editor,
  current,
  requestToken,
  unavailable,
  onCreated,
}: {
  editor: ReturnType<typeof useCustomerForm>
  current?: Customer
  requestToken?: string
  unavailable?: boolean
  onCreated?: (customer: Customer) => void
}) {
  const { t } = useTranslation()
  const updateCache = useCustomerCache()
  const { form, target, opened, close, error, setError, saving, setSaving } = editor
  const alias = target.mode === 'alias'
  const submit = form.onSubmit(async (values) => {
    if (!opened || unavailable || saving || !requestToken) return
    if (target.mode !== 'create') {
      const original = target.customer
      if (
        !current ||
        original.id !== current.id ||
        (alias
          ? original.shortName !== current.shortName
          : original.fullName !== current.fullName || original.registrationStatus !== current.registrationStatus)
      ) {
        return setError(t('customers.changed'))
      }
    }
    setSaving(true)
    setError('')
    try {
      const base = { fullName: values.fullName.trim(), registrationStatus: values.registrationStatus }
      if (target.mode === 'create') {
        const customer = await createCustomer(base, requestToken)
        onCreated?.(customer)
      } else if (target.mode === 'base') {
        const { id, fullName, registrationStatus } = await updateCustomerBase(target.customer.id, base, requestToken)
        await updateCache(id, { fullName, registrationStatus })
      } else {
        const name = values.shortName.trim() || null
        await axios.put(`${customerUrl(target.customer.id)}/alias`, { name }, csrfOptions(requestToken))
        await updateCache(target.customer.id, { shortName: name })
      }
      close()
      notifications.show({
        message: t(target.mode === 'create' ? 'customers.created' : 'customerModules.saved'),
        color: 'teal',
      })
    } catch (error) {
      const status = axios.isAxiosError(error) && error.response?.status
      setError(
        t(status === 409 ? 'customers.duplicate' : status === 404 ? 'customers.not_found' : 'customers.save_error')
      )
    } finally {
      setSaving(false)
    }
  })

  return (
    <RecordEditor
      recordParam={['customer', 'tab']}
      opened={opened}
      unavailable={unavailable}
      title={t(
        alias ? 'customerModules.edit_alias' : target.mode === 'base' ? 'customerModules.edit_base' : 'customers.add'
      )}
      saving={saving}
      error={error}
      isDirty={form.isDirty}
      onClose={close}
      onSubmit={submit}
      size="md"
    >
      {alias ? (
        <TextInput
          maxLength={100}
          label={t('customers.short_name')}
          description={t('customerModules.alias_help')}
          data-autofocus
          {...form.getInputProps('shortName')}
        />
      ) : (
        <>
          <TextInput
            required
            maxLength={200}
            data-autofocus
            label={t('customers.full_name')}
            {...form.getInputProps('fullName')}
          />
          <AppSelect
            label={t('customers.registration_status')}
            required
            allowDeselect={false}
            renderOption={renderCustomerStatusOption}
            data={registrationStatuses.map((value) => ({ value, label: t(`customers.status.${value}`) }))}
            {...form.getInputProps('registrationStatus')}
          />
          {target.mode === 'create' && (
            <Text size="sm" c="dimmed">
              {t('customers.create_hint')}
            </Text>
          )}
        </>
      )}
    </RecordEditor>
  )
}
