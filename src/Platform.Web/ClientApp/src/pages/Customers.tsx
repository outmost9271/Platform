import { Anchor, Button, Group, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiAccountSearchOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { Empty } from '@Components/Empty'
import { WithNavBar } from '@Components/WithNavbar'
import { CustomerDetails } from '@Components/customers/CustomerDetails'
import { CustomerFields, useCustomerForm } from '@Components/customers/CustomerFields'
import { CustomerPageResults } from '@Components/customers/CustomerPageResults'
import { CustomerStatus } from '@Components/customers/CustomerStatus'
import styles from '@Components/customers/CustomerWorkspace.module.css'
import {
  customersUrl,
  deleteCustomer,
  loadCustomers,
  registrationStatuses,
  type Customer,
} from '@Components/customers/customersApi'
import { customerPageSize, useCustomerPage } from '@Components/customers/useCustomerPage'
import { AppSelect } from '@Components/ui/AppSelect'
import { ConfirmRowAction } from '@Components/ui/ConfirmRowAction'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { RowAction } from '@Components/ui/RowAction'
import { SearchInput } from '@Components/ui/SearchInput'
import { useListReturn } from '@App/navigation/useListReturn'
import { usePageTitle } from '@Hooks/usePageTitle'
import { usePagedSearch } from '@Hooks/usePagedSearch'

export default function Customers() {
  const [params] = useSearchParams()
  const id = params.get('customer')
  return id ? <CustomerDetails key={id} customerId={id} /> : <CustomerListPage />
}

function CustomerListPage() {
  const { t } = useTranslation()
  const title = t('common.tab.customers')
  usePageTitle(title)
  const { page, setPage, initial, detailLink, onPageLoaded } = useListReturn(
    { search: '', status: '' },
    customerPageSize
  )
  const search = usePagedSearch(initial.search, setPage)
  const [status, setStatus] = useState(initial.status)
  const filters = { search: search.query, status }
  const filtered = Boolean(search.input.trim() || status)
  const searchBox = useRef<HTMLInputElement>(null)
  const editor = useCustomerForm()
  const editingId = editor.target.mode === 'base' ? editor.target.customer.id : undefined
  const { data, result, notice, mutate, unavailable, phase, isValidating, removeFromCache } = useCustomerPage(
    customersUrl,
    loadCustomers,
    { page, setPage, filters: search.pending ? null : filters, opened: editor.opened, onPageLoaded }
  )
  const deletingRef = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  if (unavailable && editor.opened) editor.close()

  const reset = () => {
    setPage(1)
    search.setInput('')
    setStatus('')
  }
  const created = (customer: Customer) => {
    // New customers sort first. Avoid leaving a successful creation hidden behind a filter.
    if (filtered || page !== 1) return reset()
    void mutate((current) => {
      if (!current || current.items.some((row) => row.id === customer.id)) return current
      const items = [{ ...customer, contactCount: 0 }, ...current.items].slice(0, customerPageSize)
      return { ...current, items, total: current.total + 1 }
    })
  }
  const remove = async (customer: Customer) => {
    if (!data?.requestToken || deletingRef.current.has(customer.id)) return
    deletingRef.current.add(customer.id)
    setDeleting(new Set(deletingRef.current))
    try {
      await deleteCustomer(customer.id, data.requestToken)
      await removeFromCache(customer.id)
      notifications.show({ message: t('customers.deleted'), color: 'teal' })
    } catch (error) {
      const status = axios.isAxiosError(error) && error.response?.status
      if (status === 404) {
        await removeFromCache(customer.id)
        notifications.show({ message: t('customers.not_found'), color: 'orange' })
      } else {
        notifications.show({
          message: t(status === 409 ? 'serviceTickets.referenced' : 'customers.delete_error'),
          color: 'red',
        })
      }
    } finally {
      deletingRef.current.delete(customer.id)
      setDeleting(new Set(deletingRef.current))
    }
  }

  return (
    <WithNavBar width="90%">
      <Stack className={styles.workspace}>
        <Group component="header" gap="xl">
          <Title order={2}>{title}</Title>
          {!unavailable && (
            <>
              <Group gap="xs" role="search" aria-label={title}>
                <SearchInput
                  ref={searchBox}
                  className={styles.search}
                  placeholder={t('customers.search')}
                  maxLength={200}
                  value={search.input}
                  loading={search.pending}
                  onChange={(event) => search.setInput(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === 'Escape') search.setInput('')
                    if (event.key === 'Enter') search.apply()
                  }}
                />
                <AppSelect
                  appearance="toolbar"
                  className={styles.statusFilter}
                  aria-label={t('customers.registration_status')}
                  value={status || 'all'}
                  allowDeselect={false}
                  data={[
                    { value: 'all', label: t('customers.all_statuses') },
                    ...registrationStatuses.map((value) => ({ value, label: t(`customers.status.${value}`) })),
                  ]}
                  onChange={(value) => {
                    setStatus(value === 'all' ? '' : (value ?? ''))
                    search.apply()
                  }}
                />
                <RefreshButton
                  label={t('common.button.refresh')}
                  loading={isValidating}
                  disabled={search.pending}
                  onClick={() => void mutate().catch(() => {})}
                />
                {filtered && (
                  <Button
                    variant="subtle"
                    px="xs"
                    h="var(--app-toolbar-field-size)"
                    onClick={() => {
                      reset()
                      searchBox.current?.focus()
                    }}
                  >
                    {t('customers.clear_filters')}
                  </Button>
                )}
              </Group>
              <Button
                ms="auto"
                h="var(--app-toolbar-field-size)"
                leftSection={<Icon path={mdiPlus} size={0.8} />}
                disabled={!result?.requestToken || !!notice}
                onClick={() => editor.open({ mode: 'create' })}
              >
                {t('customers.add')}
              </Button>
            </>
          )}
        </Group>
        {notice}
        <CustomerPageResults
          page={page}
          setPage={setPage}
          total={result?.total}
          pending={phase === 'pending'}
          validating={isValidating}
        >
          {result &&
            (result.items.length ? (
              <>
                <div className={`${styles.columns} ${styles.directory}`} aria-hidden="true">
                  <span>{t('customers.full_name')}</span>
                  <span>{t('customers.registration_status')}</span>
                  <span>{t('customers.short_name')}</span>
                  <span>{t('customerModules.contacts')}</span>
                  <span>{t('common.label.actions')}</span>
                </div>
                <RecordList aria-label={title}>
                  {result.items.map((customer) => {
                    const busy = deleting.has(customer.id) || (editor.saving && editingId === customer.id)
                    return (
                      <RecordListItem key={customer.id} className={`${styles.row} ${styles.directory}`}>
                        <Anchor
                          component={Link}
                          to={`/customers?customer=${encodeURIComponent(customer.id)}`}
                          {...detailLink(filters)}
                          className={styles.customerLink}
                          size="sm"
                          fw={600}
                          underline="hover"
                        >
                          {customer.fullName}
                        </Anchor>
                        <div role="group" aria-label={t('customers.registration_status')} className={styles.status}>
                          <CustomerStatus status={customer.registrationStatus} size="lg" showNormal />
                        </div>
                        <Text size="sm" role="group" aria-label={t('customers.short_name')}>
                          {customer.shortName || <span className={styles.missing}>—</span>}
                        </Text>
                        <Text size="sm" role="group" aria-label={t('customerModules.contacts')}>
                          {customer.contactCount != null
                            ? t('customers.contacts_count', { count: customer.contactCount })
                            : '—'}
                        </Text>
                        <Group gap={4} wrap="nowrap" justify="flex-end" aria-busy={busy}>
                          <RowAction
                            action="edit"
                            label={t('customers.edit')}
                            disabled={busy}
                            onClick={() => editor.open({ mode: 'base', customer })}
                          />
                          <ConfirmRowAction
                            action="delete"
                            label={t('customers.delete')}
                            disabled={busy}
                            message={t('customers.delete_confirm', { name: customer.fullName })}
                            onConfirm={() => remove(customer)}
                          />
                        </Group>
                      </RecordListItem>
                    )
                  })}
                </RecordList>
              </>
            ) : (
              <Empty
                appearance="panel"
                className={styles.empty}
                illustration={
                  filtered ? <Icon path={mdiAccountSearchOutline} size={1.7} aria-hidden /> : <EmptyDirectory />
                }
                title={t(filtered ? 'customers.no_match' : 'customers.empty')}
                description={t(filtered ? 'customers.no_match_hint' : 'customers.empty_hint')}
              />
            ))}
        </CustomerPageResults>
      </Stack>
      <CustomerFields
        editor={editor}
        current={data?.items.find((row) => row.id === editingId)}
        unavailable={unavailable}
        requestToken={data?.requestToken}
        onCreated={created}
      />
    </WithNavBar>
  )
}

function EmptyDirectory() {
  return (
    <svg
      viewBox="0 0 112 84"
      width="112"
      height="84"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <ellipse cx="56" cy="76" rx="48" ry="4" fill="currentColor" opacity=".09" stroke="none" />
      <path d="M9 39v-9a4 4 0 0 1 4-4h18l6 6h59a5 5 0 0 1 5 5v17H9Z" fill="currentColor" opacity=".22" />
      <g transform="rotate(8 57 35)">
        <rect x="24" y="9" width="65" height="44" rx="5" fill="var(--app-page-field)" />
        <circle cx="41" cy="24" r="5" />
        <path d="M32 38a9 8 0 0 1 18 0M58 23h20m-20 8h14" />
      </g>
      <path
        d="m7 47 6 23a5 5 0 0 0 5 4h76a5 5 0 0 0 5-4l6-23a4 4 0 0 0-4-5H11a4 4 0 0 0-4 5Z"
        fill="var(--app-page-field)"
      />
      <path d="M47 53h18" strokeWidth="4" opacity=".65" />
    </svg>
  )
}
