import { Button, Group, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiArrowLeft } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import { WithNavBar } from '@Components/WithNavbar'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { useExitSnapshot } from '@Hooks/useExitSnapshot'
import { usePageTitle } from '@Hooks/usePageTitle'
import classes from '@Styles/RecordList.module.css'
import { CustomerContacts, PendingContacts } from './CustomerContacts'
import { CustomerEditor } from './CustomerEditor'
import { CustomerFields, useCustomerForm } from './CustomerFields'
import { CustomerStatus } from './CustomerStatus'
import { csrfOptions, loadDetails, type CustomerDetailsData } from './customerModulesApi'
import { customerUrl, type Customer } from './customersApi'
import { useCustomerCache } from './useCustomerCache'
import { useCustomerResource } from './useCustomerResource'

export function CustomerDetails({ customerId }: { customerId: string }) {
  const { t } = useTranslation()
  const { state } = useLocation()
  const url = customerUrl(customerId)
  const { data, notice, phase, isValidating } = useCustomerResource(url, loadDetails, { customerId })
  usePageTitle(data?.customer.shortName || data?.customer.fullName || t('customerModules.details'))

  return (
    <WithNavBar width="90%">
      <Stack pt="md" gap="xl">
        <Group>
          <Button component={Link} to="/customers" state={state} variant="subtle" leftSection={<Icon path={mdiArrowLeft} size={0.8} />}>
            {t('customerModules.back')}
          </Button>
        </Group>
        {notice}
        {phase === 'pending' && (
          <>
            <PendingRegion minHeight={105}>
              <Text c="dimmed" role="status">{t('customers.loading')}</Text>
            </PendingRegion>
            <PendingContacts />
          </>
        )}
        {data && <CustomerProfile key={data.customer.id} {...data} validating={isValidating} />}
      </Stack>
    </WithNavBar>
  )
}

function CustomerProfile({ customer, requestToken, validating }: CustomerDetailsData & { validating: boolean }) {
  const { t } = useTranslation()
  const updateCache = useCustomerCache()
  const [mode, setMode] = useState<'base' | 'alias' | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const form = useCustomerForm(mode ?? 'base')
  const { display, onExitTransitionEnd } = useExitSnapshot(mode !== null, mode)
  const open = (target: 'base' | 'alias') => {
    form.begin(customer)
    setSaveError('')
    setMode(target)
  }
  const submit = form.onSubmit(async (values) => {
    if (!mode || saving || !requestToken) return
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

  const alias = (
    <Group
      component="section"
      aria-label={t('customerModules.alias')}
      gap="xs"
      wrap="nowrap"
      align="flex-start"
      className={classes.inlineTitle}
    >
      {customer.shortName ? (
        <Title order={2} className={classes.primaryName}>{customer.shortName}</Title>
      ) : (
        <Text c="dimmed" className={classes.primaryName}>{t('customerModules.no_alias')}</Text>
      )}
      <Button variant="subtle" px="xs" flex="0 0 auto" disabled={!requestToken} onClick={() => open('alias')}>
        {t('customerModules.edit_alias')}
      </Button>
    </Group>
  )

  return (
    <>
      <Stack component="header" gap={4} aria-busy={validating} style={{ overflowWrap: 'anywhere' }}>
        {customer.shortName && alias}
        <Stack component="section" aria-label={t('customerModules.base')} gap={4}>
          <Group gap="xs" wrap="nowrap" align="flex-start" className={classes.inlineTitle}>
            {customer.shortName ? (
              <Text className={classes.primaryName}>{customer.fullName}</Text>
            ) : (
              <Title order={2} className={classes.primaryName}>{customer.fullName}</Title>
            )}
            <Button variant="subtle" px="xs" flex="0 0 auto" disabled={!requestToken} onClick={() => open('base')}>
              {t('customerModules.edit_base')}
            </Button>
          </Group>
          <Group gap="xs">
            <Text c="dimmed">{t('customers.registration_status')}：</Text>
            <CustomerStatus status={customer.registrationStatus} showNormal />
          </Group>
        </Stack>
        {!customer.shortName && alias}
      </Stack>
      <CustomerContacts customerId={customer.id} requestToken={requestToken} />
      <CustomerEditor
        opened={mode !== null}
        title={t(display === 'alias' ? 'customerModules.edit_alias' : 'customerModules.edit_base')}
        onExitTransitionEnd={onExitTransitionEnd}
        saving={saving}
        error={saveError}
        isDirty={form.isDirty}
        onClose={() => setMode(null)}
        onSubmit={submit}
      >
        <CustomerFields form={form} section={display ?? 'base'} />
      </CustomerEditor>
    </>
  )
}
