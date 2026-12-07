import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Box,
  Button,
  Group,
  Pagination,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiAccountBoxMultipleOutline, mdiDeleteOutline, mdiPencilOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import useSWR from 'swr'
import { ActionIconWithConfirm } from '@Components/ActionIconWithConfirm'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { IconTabs } from '@Components/IconTabs'
import { WithNavBar } from '@Components/WithNavbar'
import { CustomerDetails } from '@Components/customers/CustomerDetails'
import {
  createCustomer,
  customersUrl,
  deleteCustomer,
  loadCustomers,
  registrationStatuses,
  updateCustomer,
  type Customer,
  type RegistrationStatus,
} from '@Components/customers/customersApi'
import { usePageTitle } from '@Hooks/usePageTitle'
import classes from '@Styles/Customers.module.css'

export default function Customers() {
  const [params] = useSearchParams()
  const id = params.get('customer')
  return id ? <CustomerDetails key={id} customerId={id} /> : <CustomerListPage />
}

function CustomerListPage() {
  const { t } = useTranslation()
  const title = t('common.tab.customers')
  usePageTitle(title)
  const [page, setPage] = useState(1)
  const { data, error, isLoading, mutate } = useSWR(`${customersUrl}?page=${page}`, loadCustomers, {
    keepPreviousData: false,
  })
  const [opened, setOpened] = useState(false)
  const [editing, setEditing] = useState<Customer | null>(null)
  const deletingRef = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const form = useForm({
    initialValues: { fullName: '', shortName: '', registrationStatus: 'normal' as RegistrationStatus },
    validate: {
      fullName: (value) => (!value.trim() || value.length > 200 ? t('customers.name_error') : null),
      shortName: (value) => (value.length > 100 ? t('customers.short_name_error') : null),
      registrationStatus: (value) => (registrationStatuses.includes(value) ? null : t('customers.status_error')),
    },
  })
  const loginRequired = axios.isAxiosError(error) && error.response?.status === 401

  const submit = form.onSubmit(async (values) => {
    if (saving || !data?.requestToken) return
    setSaving(true)
    setSaveError('')
    try {
      const input = { ...values, fullName: values.fullName.trim(), shortName: values.shortName.trim() || null }
      if (editing) await updateCustomer(editing.id, input, data.requestToken)
      else await createCustomer(input, data.requestToken)
      setOpened(false)
      form.reset()
      notifications.show({ message: t(editing ? 'customers.updated' : 'customers.created'), color: 'teal' })
      if (editing || page === 1) void mutate().catch(() => {})
      else setPage(1)
    } catch (error) {
      setSaveError(
        t(
          axios.isAxiosError(error) && error.response?.status === 409
            ? 'customers.duplicate'
            : axios.isAxiosError(error) && error.response?.status === 404
              ? 'customers.not_found'
              : 'customers.save_error'
        )
      )
    } finally {
      setSaving(false)
    }
  })

  const remove = async (customer: Customer) => {
    if (!data?.requestToken || deletingRef.current.has(customer.id)) return
    deletingRef.current.add(customer.id)
    setDeleting(new Set(deletingRef.current))
    try {
      await deleteCustomer(customer.id, data.requestToken)
      notifications.show({ message: t('customers.deleted'), color: 'teal' })
    } catch (error) {
      if (!axios.isAxiosError(error) || error.response?.status !== 404) {
        notifications.show({
          message: t(
            axios.isAxiosError(error) && error.response?.status === 409
              ? 'serviceTickets.referenced'
              : 'customers.delete_error'
          ),
          color: 'red',
        })
        return
      }
      notifications.show({ message: t('customers.not_found'), color: 'orange' })
    } finally {
      deletingRef.current.delete(customer.id)
      setDeleting(new Set(deletingRef.current))
    }
    const latest = await mutate().catch(() => undefined)
    if (latest) setPage((current) => Math.min(current, Math.max(1, Math.ceil(latest.total / 30))))
  }

  return (
    <WithNavBar width="90%">
      <Stack pt="md">
        <IconTabs
          withIcon
          active={0}
          aria-label={t('common.tab.customer_management')}
          style={{ justifyContent: 'flex-end' }}
          tabs={[{ tabKey: 'customers', label: title, icon: <Icon path={mdiAccountBoxMultipleOutline} size={1} /> }]}
        />
        <Group justify="space-between">
          <Title order={2}>{title}</Title>
          {data && !error && (
            <Button
              leftSection={<Icon path={mdiPlus} size={0.8} />}
              onClick={() => {
                setEditing(null)
                form.reset()
                setSaveError('')
                setOpened(true)
              }}
            >
              {t('customers.add')}
            </Button>
          )}
        </Group>
        {isLoading && !data && (
          <Text c="dimmed" role="status">
            {t('customers.loading')}
          </Text>
        )}
        {error && (
          <Alert color={loginRequired ? 'gray' : 'red'}>
            {loginRequired ? (
              <Anchor component={Link} to="/account/login?from=/customers">
                {t('customers.login')}
              </Anchor>
            ) : (
              <Stack gap="xs">
                <Text>{t('customers.load_error')}</Text>
                <Button variant="default" onClick={() => void mutate().catch(() => {})}>
                  {t('customers.retry')}
                </Button>
              </Stack>
            )}
          </Alert>
        )}
        {data && !loginRequired && (
          <>
            {data.items.length ? (
              <Box component="ul" className={classes.list} aria-label={title}>
                {data.items.map((customer) => (
                  <li key={customer.id} className={classes.row}>
                    <div className={classes.name}>
                      <Anchor component={Link} to={`/customers?customer=${customer.id}`} fw={600} c="inherit">
                        {customer.shortName || customer.fullName}
                      </Anchor>
                      {customer.shortName && (
                        <Text size="sm" c="dimmed">
                          {customer.fullName}
                        </Text>
                      )}
                    </div>
                    <Group gap="xs" wrap="nowrap" className={classes.actions}>
                      {customer.registrationStatus !== 'normal' && (
                        <Badge
                          variant="light"
                          color={
                            ['cancelled', 'revoked', 'revoked_not_cancelled'].includes(customer.registrationStatus)
                              ? 'red'
                              : 'orange'
                          }
                          className={classes.status}
                        >
                          {t(`customers.status.${customer.registrationStatus}`)}
                        </Badge>
                      )}
                      <Group
                        gap={4}
                        wrap="nowrap"
                        aria-busy={deleting.has(customer.id) || (saving && editing?.id === customer.id)}
                      >
                        <Tooltip label={t('customers.edit')}>
                          <ActionIcon
                            aria-label={t('customers.edit')}
                            disabled={deleting.has(customer.id) || (saving && editing?.id === customer.id)}
                            onClick={() => {
                              setEditing(customer)
                              form.setValues({
                                fullName: customer.fullName,
                                shortName: customer.shortName ?? '',
                                registrationStatus: customer.registrationStatus,
                              })
                              form.clearErrors()
                              setSaveError('')
                              setOpened(true)
                            }}
                          >
                            <Icon path={mdiPencilOutline} size={0.85} />
                          </ActionIcon>
                        </Tooltip>
                        <ActionIconWithConfirm
                          iconPath={mdiDeleteOutline}
                          color="red"
                          title={t('customers.delete')}
                          message={t('customers.delete_confirm', { name: customer.fullName })}
                          disabled={deleting.has(customer.id) || (saving && editing?.id === customer.id)}
                          onClick={() => remove(customer)}
                        />
                      </Group>
                    </Group>
                  </li>
                ))}
              </Box>
            ) : (
              <Empty mdiPath={mdiAccountBoxMultipleOutline} />
            )}
            <Group justify="space-between">
              <Text size="sm" c="dimmed">
                {t('customers.total', { count: data.total })}
              </Text>
              {data.total > 30 && <Pagination total={Math.ceil(data.total / 30)} value={page} onChange={setPage} />}
            </Group>
          </>
        )}
      </Stack>
      <DraggableModal
        opened={opened}
        onClose={() => {
          if (!saving) setOpened(false)
        }}
        title={t(editing ? 'customers.edit' : 'customers.add')}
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
            <TextInput
              label={t('customers.full_name')}
              required
              maxLength={200}
              data-autofocus
              {...form.getInputProps('fullName')}
            />
            <Select
              label={t('customers.registration_status')}
              required
              allowDeselect={false}
              data={registrationStatuses.map((value) => ({ value, label: t(`customers.status.${value}`) }))}
              {...form.getInputProps('registrationStatus')}
            />
            <Title order={4}>{t('customerModules.alias')}</Title>
            <TextInput label={t('customers.short_name')} maxLength={100} {...form.getInputProps('shortName')} />
            <Group justify="flex-end" mt="md">
              <Button variant="default" onClick={() => setOpened(false)}>
                {t('common.modal.cancel')}
              </Button>
              <Button type="submit" loading={saving}>
                {t('customers.save')}
              </Button>
            </Group>
          </Stack>
        </form>
      </DraggableModal>
    </WithNavBar>
  )
}
