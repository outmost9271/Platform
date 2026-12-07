import { Alert, Anchor, Badge, Button, Group, Select, Stack, Text, TextInput, Title } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiAccountBoxMultipleOutline, mdiArrowLeft } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import useSWR from 'swr'
import { DraggableModal } from '@Components/DraggableModal'
import { IconTabs } from '@Components/IconTabs'
import { WithNavBar } from '@Components/WithNavbar'
import { usePageTitle } from '@Hooks/usePageTitle'
import { CustomerContacts } from './CustomerContacts'
import { csrfOptions, loadDetails } from './customerModulesApi'
import { registrationStatuses } from './customersApi'

export function CustomerDetails({ customerId }: { customerId: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const url = `/api/customers/${customerId}`
  const { data, error, mutate } = useSWR(url, loadDetails)
  const [mode, setMode] = useState<'base' | 'alias' | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const form = useForm({
    initialValues: { fullName: '', registrationStatus: 'normal', shortName: '' },
    validate: {
      fullName: (value) =>
        mode === 'base' && (!value.trim() || value.length > 200) ? t('customers.name_error') : null,
      shortName: (value) => (value.length > 100 ? t('customers.short_name_error') : null),
    },
  })
  usePageTitle(data?.customer.shortName || data?.customer.fullName || t('customerModules.details'))
  const open = (target: 'base' | 'alias') => {
    if (!data) return
    form.setValues({
      fullName: data.customer.fullName,
      registrationStatus: data.customer.registrationStatus,
      shortName: data.customer.shortName ?? '',
    })
    form.clearErrors()
    setSaveError('')
    setMode(target)
  }
  const submit = form.onSubmit(async (values) => {
    if (!mode || !data || saving) return
    setSaving(true)
    setSaveError('')
    try {
      await axios.put(
        `${url}/${mode}`,
        mode === 'base'
          ? { fullName: values.fullName.trim(), registrationStatus: values.registrationStatus }
          : { name: values.shortName.trim() || null },
        csrfOptions(data.requestToken)
      )
      setMode(null)
      notifications.show({ message: t('customerModules.saved'), color: 'teal' })
      void mutate().catch(() => {})
    } catch (error) {
      setSaveError(
        t(axios.isAxiosError(error) && error.response?.status === 409 ? 'customers.duplicate' : 'customers.save_error')
      )
    } finally {
      setSaving(false)
    }
  })
  return (
    <WithNavBar width="90%">
      <Stack pt="md" gap="xl">
        <IconTabs
          withIcon
          active={0}
          aria-label={t('common.tab.customer_management')}
          style={{ justifyContent: 'flex-end' }}
          tabs={[
            {
              tabKey: 'customers',
              label: t('common.tab.customers'),
              icon: <Icon path={mdiAccountBoxMultipleOutline} size={1} />,
            },
          ]}
          onTabChange={() => navigate('/customers')}
        />
        <Group>
          <Button
            component={Link}
            to="/customers"
            variant="subtle"
            leftSection={<Icon path={mdiArrowLeft} size={0.8} />}
          >
            {t('customerModules.back')}
          </Button>
        </Group>
        {error ? (
          <Alert color="red">
            <Stack gap="xs">
              <Text>
                {t(
                  axios.isAxiosError(error) && error.response?.status === 404
                    ? 'customerModules.missing'
                    : 'customers.load_error'
                )}
              </Text>
              <Button variant="default" onClick={() => void mutate().catch(() => {})}>
                {t('customers.retry')}
              </Button>
              <Anchor
                component={Link}
                to={`/account/login?from=${encodeURIComponent(`/customers?customer=${customerId}`)}`}
              >
                {t('common.tab.account.login')}
              </Anchor>
            </Stack>
          </Alert>
        ) : !data ? (
          <Text c="dimmed" role="status">
            {t('customers.loading')}
          </Text>
        ) : (
          <>
            <Stack gap={4}>
              <Title order={2}>{data.customer.shortName || data.customer.fullName}</Title>
              {data.customer.shortName && <Text c="dimmed">{data.customer.fullName}</Text>}
            </Stack>
            <Stack component="section" aria-label={t('customerModules.base')} gap="sm">
              <Group justify="space-between">
                <Title order={3}>{t('customerModules.base')}</Title>
                <Button variant="subtle" onClick={() => open('base')}>
                  {t('customerModules.edit_base')}
                </Button>
              </Group>
              <Text>
                {t('customers.full_name')}：{data.customer.fullName}
              </Text>
              <Group gap="xs">
                <Text>{t('customers.registration_status')}：</Text>
                {data.customer.registrationStatus === 'normal' ? (
                  <Text c="dimmed">{t('customers.status.normal')}</Text>
                ) : (
                  <Badge color="red" variant="light">
                    {t(`customers.status.${data.customer.registrationStatus}`)}
                  </Badge>
                )}
              </Group>
            </Stack>
            <Stack component="section" aria-label={t('customerModules.alias')} gap="sm">
              <Group justify="space-between">
                <Title order={3}>{t('customerModules.alias')}</Title>
                <Button variant="subtle" onClick={() => open('alias')}>
                  {t('customerModules.edit_alias')}
                </Button>
              </Group>
              <Text c={data.customer.shortName ? undefined : 'dimmed'}>
                {data.customer.shortName || t('customerModules.no_alias')}
              </Text>
            </Stack>
            <CustomerContacts customerId={customerId} requestToken={data.requestToken} />
          </>
        )}
        <DraggableModal
          opened={mode !== null}
          title={t(mode === 'base' ? 'customerModules.edit_base' : 'customerModules.edit_alias')}
          onClose={() => {
            if (!saving) setMode(null)
          }}
          size="lg"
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
              {mode === 'base' ? (
                <>
                  <TextInput
                    required
                    maxLength={200}
                    label={t('customers.full_name')}
                    {...form.getInputProps('fullName')}
                  />
                  <Select
                    required
                    allowDeselect={false}
                    label={t('customers.registration_status')}
                    data={registrationStatuses.map((value) => ({ value, label: t(`customers.status.${value}`) }))}
                    {...form.getInputProps('registrationStatus')}
                  />
                </>
              ) : (
                <TextInput
                  maxLength={100}
                  label={t('customers.short_name')}
                  description={t('customerModules.alias_help')}
                  {...form.getInputProps('shortName')}
                />
              )}
              <Group justify="flex-end">
                <Button variant="default" onClick={() => setMode(null)}>
                  {t('common.modal.cancel')}
                </Button>
                <Button loading={saving} type="submit">
                  {t('customers.save')}
                </Button>
              </Group>
            </Stack>
          </form>
        </DraggableModal>
      </Stack>
    </WithNavBar>
  )
}
