import { Anchor, Button, Group, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiAccountBoxMultipleOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { ConfirmRowAction } from '@Components/ui/ConfirmRowAction'
import { RowAction } from '@Components/ui/RowAction'
import { Empty } from '@Components/Empty'
import { WithNavBar } from '@Components/WithNavbar'
import { CustomerDetails } from '@Components/customers/CustomerDetails'
import { CustomerEditor } from '@Components/customers/CustomerEditor'
import { CustomerFields, useCustomerForm } from '@Components/customers/CustomerFields'
import { CustomerPageResults } from '@Components/customers/CustomerPageResults'
import { CustomerStatus } from '@Components/customers/CustomerStatus'
import { useCustomerCache } from '@Components/customers/useCustomerCache'
import { customerPageSize, useCustomerPage } from '@Components/customers/useCustomerPage'
import {
  createCustomer,
  customersUrl,
  deleteCustomer,
  loadCustomers,
  updateCustomer,
  type Customer,
} from '@Components/customers/customersApi'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { useListReturn } from '@Hooks/useListReturn'
import { usePageTitle } from '@Hooks/usePageTitle'
import classes from '@Styles/RecordList.module.css'

export default function Customers() {
  const [params] = useSearchParams()
  const id = params.get('customer')
  return id ? <CustomerDetails key={id} customerId={id} /> : <CustomerListPage />
}

function CustomerListPage() {
  const { t } = useTranslation()
  const title = t('common.tab.customers')
  usePageTitle(title)
  const { page, setPage, detailLink, onPageLoaded } = useListReturn(null, customerPageSize)
  const [opened, setOpened] = useState(false)
  const { data, result, notice, mutate, unavailable, phase, isValidating, removeFromCache } = useCustomerPage(
    customersUrl, loadCustomers, { page, setPage, opened, onPageLoaded }
  )
  const updateCache = useCustomerCache()
  const [editing, setEditing] = useState<Customer | null>(null)
  const deletingRef = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const form = useCustomerForm()
  if (unavailable && opened) setOpened(false)
  const open = (customer?: Customer) => {
    form.begin(customer)
    setEditing(customer ?? null)
    setSaveError('')
    setOpened(true)
  }

  const submit = form.onSubmit(async (values) => {
    if (!opened || saving || !data?.requestToken) return
    if (editing) {
      const latest = data.items.find((item) => item.id === editing.id)
      if (!latest || form.changedSinceOpen(latest)) return setSaveError(t('customers.changed'))
    }
    setSaving(true)
    setSaveError('')
    try {
      const input = { ...values, fullName: values.fullName.trim(), shortName: values.shortName.trim() || null }
      if (editing) {
        const saved = await updateCustomer(editing.id, input, data.requestToken)
        await updateCache(saved.id, saved)
      } else {
        await createCustomer(input, data.requestToken)
        if (page === 1) void mutate()
        else setPage(1)
      }
      setOpened(false)
      notifications.show({ message: t(editing ? 'customers.updated' : 'customers.created'), color: 'teal' })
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
      await removeFromCache(customer.id)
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
      await removeFromCache(customer.id)
      notifications.show({ message: t('customers.not_found'), color: 'orange' })
    } finally {
      deletingRef.current.delete(customer.id)
      setDeleting(new Set(deletingRef.current))
    }
  }

  return (
    <WithNavBar width="90%">
      <Stack pt="md">
        <Group justify="space-between">
          <Title order={2}>{title}</Title>
          {!unavailable && (
            <Button leftSection={<Icon path={mdiPlus} size={0.8} />} disabled={!result?.requestToken || !!notice} onClick={() => open()}>
              {t('customers.add')}
            </Button>
          )}
        </Group>
        {notice}
        <CustomerPageResults
          page={page} setPage={setPage} total={result?.total} pending={phase === 'pending'} validating={isValidating}
        >
          {result && (
            result.items.length ? (
              <RecordList aria-label={title}>
                {result.items.map((customer) => (
                  <RecordListItem key={customer.id} className={classes.stackActions}>
                    <Stack gap={0} align="flex-start" className={classes.name}>
                      <Anchor
                        component={Link}
                        to={`/customers?customer=${customer.id}`}
                        {...detailLink(null)}
                        className={classes.primaryName}
                        fw={600}
                        underline="always"
                      >
                        {customer.shortName || customer.fullName}
                      </Anchor>
                      {customer.shortName && (
                        <Text size="sm" c="dimmed">
                          {customer.fullName}
                        </Text>
                      )}
                    </Stack>
                    <Group gap="xs" wrap="nowrap" justify="flex-end" className={classes.actions}>
                      <CustomerStatus status={customer.registrationStatus} />
                      <Group
                        gap={4}
                        wrap="nowrap"
                        aria-busy={deleting.has(customer.id) || (saving && editing?.id === customer.id)}
                      >
                        <RowAction
                          action="edit"
                          label={t('customers.edit')}
                          disabled={deleting.has(customer.id) || (saving && editing?.id === customer.id)}
                          onClick={() => open(customer)}
                        />
                        <ConfirmRowAction
                          action="delete"
                          label={t('customers.delete')}
                          message={t('customers.delete_confirm', { name: customer.fullName })}
                          disabled={deleting.has(customer.id) || (saving && editing?.id === customer.id)}
                          onConfirm={() => remove(customer)}
                        />
                      </Group>
                    </Group>
                  </RecordListItem>
                ))}
              </RecordList>
            ) : (
              <Empty appearance="panel" mdiPath={mdiAccountBoxMultipleOutline} />
            )
          )}
        </CustomerPageResults>
      </Stack>
      <CustomerEditor
        opened={opened}
        unavailable={unavailable}
        title={t(editing ? 'customers.edit' : 'customers.add')}
        saving={saving}
        error={saveError}
        isDirty={form.isDirty}
        onClose={() => setOpened(false)}
        onSubmit={submit}
      >
        <CustomerFields form={form} />
      </CustomerEditor>
    </WithNavBar>
  )
}
