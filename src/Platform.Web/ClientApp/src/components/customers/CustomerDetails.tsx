import { Button, Group, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiArrowLeft } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { WithNavBar } from '@Components/WithNavbar'
import { usePageTitle } from '@Hooks/usePageTitle'
import { CustomerContacts } from './CustomerContacts'
import { CustomerEditor } from './CustomerEditor'
import { CustomerFields, useCustomerForm } from './CustomerFields'
import { CustomerStatus } from './CustomerStatus'
import { csrfOptions, loadDetails, type CustomerDetailsData } from './customerModulesApi'
import { customerUrl, type Customer } from './customersApi'
import { useCustomerCache } from './useCustomerCache'
import { useCustomerResource } from './useCustomerResource'

export function CustomerDetails({ customerId }: { customerId: string }) {
  const { t } = useTranslation()
  const url = customerUrl(customerId)
  const { data, notice } = useCustomerResource(url, loadDetails, customerId)
  usePageTitle(data?.customer.shortName || data?.customer.fullName || t('customerModules.details'))

  return (
    <WithNavBar width="90%">
      <Stack pt="md" gap="xl">
        <Group>
          <Button component={Link} to="/customers" variant="subtle" leftSection={<Icon path={mdiArrowLeft} size={0.8} />}>
            {t('customerModules.back')}
          </Button>
        </Group>
        {notice}
        {data && <CustomerProfile key={data.customer.id} {...data} />}
      </Stack>
    </WithNavBar>
  )
}

function CustomerProfile({ customer, requestToken }: CustomerDetailsData) {
  const { t } = useTranslation()
  const updateCache = useCustomerCache()
  const [mode, setMode] = useState<'base' | 'alias' | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const form = useCustomerForm(mode ?? 'base')
  const open = (target: 'base' | 'alias') => {
    form.begin(customer)
    setSaveError('')
    setMode(target)
  }
  const submit = form.onSubmit(async (values) => {
    if (!mode || saving) return
    if (form.changedSinceOpen(customer)) return setSaveError(t('customers.changed'))
    setSaving(true)
    setSaveError('')
    try {
      const url = `${customerUrl(customer.id)}/${mode}`
      if (mode === 'base') {
        const { data } = await axios.put<Customer>(url, {
          fullName: values.fullName.trim(), registrationStatus: values.registrationStatus,
        }, csrfOptions(requestToken))
        await updateCache(customer.id, { fullName: data.fullName, registrationStatus: data.registrationStatus })
      } else {
        const name = values.shortName.trim() || null
        await axios.put(url, { name }, csrfOptions(requestToken))
        await updateCache(customer.id, { shortName: name })
      }
      setMode(null)
      notifications.show({ message: t('customerModules.saved'), color: 'teal' })
    } catch (error) {
      setSaveError(
        t(axios.isAxiosError(error) && error.response?.status === 409 ? 'customers.duplicate' : 'customers.save_error')
      )
    } finally {
      setSaving(false)
    }
  })

  return (
    <>
      <Stack gap={4}>
        <Title order={2}>{customer.shortName || customer.fullName}</Title>
        {customer.shortName && <Text c="dimmed">{customer.fullName}</Text>}
      </Stack>
      <Stack component="section" aria-label={t('customerModules.base')} gap="sm">
        <Group justify="space-between">
          <Title order={3}>{t('customerModules.base')}</Title>
          <Button variant="subtle" onClick={() => open('base')}>
            {t('customerModules.edit_base')}
          </Button>
        </Group>
        <Text>
          {t('customers.full_name')}：{customer.fullName}
        </Text>
        <Group gap="xs">
          <Text>{t('customers.registration_status')}：</Text>
          <CustomerStatus status={customer.registrationStatus} showNormal />
        </Group>
      </Stack>
      <Stack component="section" aria-label={t('customerModules.alias')} gap="sm">
        <Group justify="space-between">
          <Title order={3}>{t('customerModules.alias')}</Title>
          <Button variant="subtle" onClick={() => open('alias')}>
            {t('customerModules.edit_alias')}
          </Button>
        </Group>
        <Text c={customer.shortName ? undefined : 'dimmed'}>
          {customer.shortName || t('customerModules.no_alias')}
        </Text>
      </Stack>
      <CustomerContacts customerId={customer.id} requestToken={requestToken} />
      <CustomerEditor
        opened={mode !== null}
        title={t(mode === 'alias' ? 'customerModules.edit_alias' : 'customerModules.edit_base')}
        saving={saving}
        error={saveError}
        isDirty={form.isDirty}
        onClose={() => setMode(null)}
        onSubmit={submit}
      >
        <CustomerFields form={form} />
      </CustomerEditor>
    </>
  )
}
