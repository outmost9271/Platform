import { Anchor, Button, Group } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiAccountSearchOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useModals } from '@mantine/modals'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { Empty } from '@Shared/ui/Empty'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { CustomerDetails } from './components/CustomerDetails'
import { CustomerFields, useCustomerForm } from './components/CustomerFields'
import { CustomerPageResults, CustomerRecordActions } from './components/CustomerPageResults'
import { CustomerStatus } from './components/CustomerStatus'
import styles from './CustomerWorkspace.module.css'
import {
  customersUrl,
  deleteCustomer,
  loadCustomers,
  registrationStatuses,
  type Customer,
} from './api/customersApi'
import { customerPageSize, useCustomerPage } from './hooks/useCustomerPage'
import { AppSelect } from '@Shared/ui/AppSelect'
import { RecordDialog, useRecordSelection } from '@Shared/ui/BusinessTable'
import { RecordButton, RecordList } from '@Shared/ui/RecordList'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { SearchInput } from '@Shared/ui/SearchInput'
import { useListReturn } from '@App/navigation/useListReturn'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { usePagedSearch } from '@Shared/hooks/usePagedSearch'

export default function Customers() {
  const [params] = useSearchParams()
  const id = params.get('customer')
  return id ? <CustomerDetails key={id} customerId={id} /> : <CustomerListPage />
}

function CustomerListPage() {
  const { t } = useTranslation()
  const listTitle = t('common.tab.customers')
  usePageTitle(listTitle)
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
  const { selected, select, close } = useRecordSelection(result?.items)
  const { modals } = useModals()
  const busy = !!selected && deleting.has(selected.id)
  const contactsCount = (count: number) => count != null ? t('customers.contacts_count', { count }) : '—'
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
    <WorkspacePage title={t('common.tab.customer_management')}>
      {!unavailable && (
        <WorkspaceToolbar
          actions={
            <Button
              h="var(--app-toolbar-field-size)"
              leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />}
              disabled={!result?.requestToken || !!notice}
              onClick={() => editor.open({ mode: 'create' })}
            >
              {t('customers.add')}
            </Button>
          }
        >
          <Group gap="xs" miw={0} role="search" aria-label={listTitle}>
            <SearchInput
              ref={searchBox}
              w="clamp(17rem, 25vw, 24rem)"
              maw="100%"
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
        </WorkspaceToolbar>
      )}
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
              </div>
              <RecordList variant="clickable" aria-label={listTitle}>
                {result.items.map((customer) => (
                  <li key={customer.id}>
                    <RecordButton
                      className={styles.directory}
                      aria-label={customer.fullName}
                      aria-description={[t(`customers.status.${customer.registrationStatus}`), customer.shortName]
                        .filter(Boolean).join(' · ')}
                      onClick={() => select(customer.id)}
                    >
                      <span data-record-title>{customer.fullName}</span>
                      <span className={styles.status}>
                        <CustomerStatus status={customer.registrationStatus} size="lg" showNormal />
                      </span>
                      <span>{customer.shortName || <span className={styles.missing}>—</span>}</span>
                      <span>{contactsCount(customer.contactCount)}</span>
                    </RecordButton>
                  </li>
                ))}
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
      {selected && (
        <RecordDialog
          key={selected.id}
          title={selected.fullName}
          onClose={close}
          paused={editor.opened || modals.length > 0}
          busy={busy}
          fields={[
            {
              label: t('customers.registration_status'),
              value: (
                <span className={styles.status}>
                  <CustomerStatus status={selected.registrationStatus} size="lg" showNormal />
                </span>
              ),
            },
            { label: t('customers.short_name'), value: selected.shortName || '—' },
            { label: t('customerModules.contacts'), value: contactsCount(selected.contactCount) },
          ]}
          actions={
            <>
              <Anchor
                component={Link}
                to={`/customers?customer=${encodeURIComponent(selected.id)}`}
                {...detailLink(filters)}
                size="sm"
                fw={600}
                underline="always"
              >
                {t('customerModules.details')}
              </Anchor>
              <CustomerRecordActions
                name={selected.fullName}
                editing={editor.opened}
                disabled={busy || !result?.requestToken}
                onEdit={() => editor.open({ mode: 'base', customer: selected })}
                onDelete={() => remove(selected)}
              />
            </>
          }
        />
      )}
      <CustomerFields
        editor={editor}
        current={data?.items.find((row) => row.id === editingId)}
        unavailable={unavailable}
        requestToken={data?.requestToken}
        onCreated={created}
      />
    </WorkspacePage>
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
