import { Alert, Button, Group, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiAccountMultipleOutline, mdiFolderOutline, mdiMessageTextOutline, mdiPencilOutline, mdiTicketOutline, mdiViewDashboardOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useSearchParams } from 'react-router'
import { IconTabs } from '@App/layout/IconTabs'
import { WithNavBar } from '@App/layout/WithNavbar'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { usePermission } from '@App/session/useUser'
import { DetailBackLink } from '@Shared/ui/DetailBackLink'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RowAction } from '@Shared/ui/RowAction'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { CustomerChannels } from './CustomerChannels'
import { CustomerContacts, PendingContacts } from './CustomerContacts'
import { CustomerFields, useCustomerForm } from './CustomerFields'
import { CustomerFollowUps } from './CustomerFollowUps'
import { CustomerOverview } from './CustomerOverview'
import { CustomerDeleteAction } from './CustomerPageResults'
import { CustomerActionSlot } from './CustomerPanelActions'
import { CustomerRelatedRecords } from './CustomerRelatedRecords'
import { CustomerStatus } from './CustomerStatus'
import styles from '../CustomerWorkspace.module.css'
import { loadDetails, type CustomerDetailsData, type CustomerRecordCounts } from '../api/customerModulesApi'
import { customersUrl, customerUrl, deleteCustomer, type CustomerList } from '../api/customersApi'
import { useRemoveCustomerRecord } from '../hooks/useCustomerCache'
import { useCustomerResource } from '../hooks/useCustomerResource'
import { customerParams, overviewScope } from '../model/customerOverview'
import type { DetailTab } from '../model/customerDrill'
import { CustomerDrillBar } from './CustomerDrillBar'

export function CustomerDetails({ customerId }: { customerId: string }) {
  const { t } = useTranslation()
  // A cached profile may predate a permission change. Do not reveal channel snapshots until this visit is confirmed.
  const [confirmed, setConfirmed] = useState(false)
  const { data, notice, phase, isValidating } = useCustomerResource(customerUrl(customerId), loadDetails, {
    customerId, pageState: () => 'ready', onSuccess: () => setConfirmed(true),
  })
  usePageTitle(data?.customer.fullName || t('customerModules.details'))
  const { state } = useLocation()
  const [params] = useSearchParams()
  const removeFromCache = useRemoveCustomerRecord<CustomerList>(customersUrl)
  const pending = useRef(false)
  const [deleting, setDeleting] = useState(false)
  const [deleted, setDeleted] = useState(false)
  const remove = async () => {
    if (pending.current || !data?.requestToken || customerUrl(data.customer.id) !== customerUrl(customerId)) return
    pending.current = true
    setDeleting(true)
    let missing = false
    try {
      await deleteCustomer(data.customer.id, data.requestToken)
    } catch (error) {
      const status = axios.isAxiosError(error) && error.response?.status
      if (status !== 404) {
        pending.current = false
        setDeleting(false)
        notifications.show({ message: t(status === 409 ? 'customers.referenced' : 'customers.delete_error'), color: 'red' })
        return
      }
      missing = true
    }
    await removeFromCache(data.customer.id)
    notifications.show({ message: t(missing ? 'customers.not_found' : 'customers.deleted'), color: missing ? 'orange' : 'teal' })
    setDeleted(true)
  }
  // A late completion must not navigate away from another customer or a different workspace.
  if (deleted) return <Navigate replace to="/customers" state={state} />

  return (
    <WithNavBar>
      <Stack className={styles.workspace} gap="md" inert={deleting || undefined} aria-busy={deleting || undefined}>
        {!data && <CustomerBackLink />}
        {notice}
        {phase === 'pending' && (
          <>
            <PendingRegion minHeight="var(--app-toolbar-field-size)">
              <Text c="dimmed" role="status">{t('customers.loading')}</Text>
            </PendingRegion>
            {params.get('tab') === 'contacts' && <PendingContacts />}
          </>
        )}
        {data && <CustomerProfile key={data.customer.id} {...data} channels={confirmed ? data.channels : null}
          validating={isValidating} deleting={deleting} onDelete={remove} />}
      </Stack>
    </WithNavBar>
  )
}

function CustomerBackLink() {
  const { t } = useTranslation()
  const { state } = useLocation()
  return <DetailBackLink to="/customers" state={state} label={t('customerModules.back')} />
}

function CustomerProfile({ customer, counts, channels, requestToken, validating, deleting, onDelete }: CustomerDetailsData & {
  validating: boolean; deleting: boolean; onDelete: () => Promise<void>
}) {
  const { t } = useTranslation()
  const editor = useCustomerForm()
  const session = usePermission()
  const company = [
    [t('customers.credit_code'), customer.creditCode],
    [t('customers.industry'), customer.industry],
    [t('customers.address'), customer.address],
    [t('customers.notes'), customer.notes],
  ].filter(([, value]) => value)
  return (
    <>
      <section aria-label={t('customerModules.base')} className={styles.profile} aria-busy={validating}>
        <div className={styles.identity}>
          <CustomerBackLink />
          <Title order={1} size="h2">{customer.fullName}</Title>
          <div className={styles.status} role="group" aria-label={t('customers.registration_status')}>
            <CustomerStatus status={customer.registrationStatus} size="lg" />
          </div>
          <Group className={styles.actions} wrap="nowrap" gap="xs">
            <Button variant="default" h="var(--app-toolbar-field-size)"
              leftSection={<Icon path={mdiPencilOutline} size={0.85} aria-hidden />}
              disabled={!requestToken || deleting} onClick={() => editor.open({ mode: 'base', customer })}>
              {t('customerModules.edit_base')}
            </Button>
            <CustomerDeleteAction name={customer.fullName} disabled={!requestToken || deleting || editor.opened} onDelete={onDelete} />
          </Group>
        </div>
        {company.length > 0 && (
          <Group align="start" gap="md" fz="sm">
            {company.map(([label, value]) => (
              <div key={label} className={styles.extension}>
                <span>{label}</span>
                <span className={styles.notes}>{value}</span>
              </div>
            ))}
          </Group>
        )}
        <div className={styles.extensions} role="group" aria-label={t('customerModules.extensions')}>
          <section className={styles.extension} aria-label={t('customers.short_name')}>
            <span>{t('customers.short_name')}</span>
            <span className={customer.shortName ? undefined : styles.missing}>{customer.shortName || t('customerModules.no_alias')}</span>
            <RowAction action="edit" label={t('customerModules.edit_alias')} disabled={!requestToken || deleting}
              onClick={() => editor.open({ mode: 'alias', customer })} />
          </section>
          {channels && session.allows('channels.access') && (
            <CustomerChannels customerId={customer.id} channels={channels} requestToken={requestToken} disabled={deleting} />
          )}
        </div>
      </section>
      <CustomerPanels customerId={customer.id} counts={counts} requestToken={requestToken} channels={channels} />
      <CustomerFields editor={editor} current={customer} requestToken={requestToken} />
    </>
  )
}

function detailTab(key: string | null): DetailTab | undefined {
  return key === 'contacts' || key === 'projects' || key === 'tickets' || key === 'follow-ups' ? key : undefined
}

function CustomerPanels({ customerId, counts, requestToken, channels }: {
  customerId: string; counts: CustomerRecordCounts; requestToken: string; channels: CustomerDetailsData['channels']
}) {
  const { t } = useTranslation()
  const session = usePermission()
  const { state } = useLocation()
  const [params, setParams] = useSearchParams()
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const tab = detailTab(params.get('tab')) ?? 'overview'
  const drill = tab !== 'overview' && params.get('drill') === '1'
  const scope = overviewScope(params, getBusinessToday())

  // A panel's fresh total takes precedence until the next customer snapshot, including after a write.
  const [live, setLive] = useState<{ base: CustomerRecordCounts; values: Partial<CustomerRecordCounts> }>()
  const totals = live && live.base === counts ? { ...counts, ...live.values } : counts
  const projectsAllowed = counts?.projects != null && totals?.projects != null && session.allows('projects.access')
  const channelsAllowed = channels != null && session.allows('channels.access')
  const onTotalChange = useCallback((total: number | null) => {
    if (tab === 'overview') return
    const key = tab === 'follow-ups' ? 'followUps' : tab
    if (total === null && key !== 'projects') return
    setLive((current) => {
      const values = current?.base === counts ? current?.values : undefined
      if ((values?.[key] === undefined ? counts?.[key] : values[key]) === total) return current
      return { base: counts, values: { ...values, [key]: total } }
    })
  }, [counts, tab])
  const tabs = [
    { tabKey: 'overview', icon: mdiViewDashboardOutline, label: t('customers.overview.title') },
    { tabKey: 'contacts', icon: mdiAccountMultipleOutline, label: t('customerModules.contacts'), count: totals?.contacts },
    ...(projectsAllowed ? [{ tabKey: 'projects', icon: mdiFolderOutline, label: t('customers.related.projects'), count: totals?.projects ?? undefined }] : []),
    { tabKey: 'tickets', icon: mdiTicketOutline, label: t('common.tab.service_tickets'), count: totals?.tickets },
    { tabKey: 'follow-ups', icon: mdiMessageTextOutline, label: t('customers.history_tab'), count: totals?.followUps },
  ]
  const active = tabs.findIndex((item) => item.tabKey === tab)
  const selectTab = (key: string) => {
    const next = customerParams(customerId, scope, detailTab(key))
    setParams(next, { replace: true, state, preventScrollReset: true })
  }
  return (
    <CustomerActionSlot.Provider value={slot}>
      <IconTabs aria-label={t('customerModules.details')} active={active < 0 ? null : active} tabs={tabs}
        onTabChange={(_, key) => { if (tab !== key) selectTab(key) }}
        asidePosition="end" aside={<div className={styles.panelActions} ref={setSlot} />}>
        {drill && active >= 0 && <CustomerDrillBar tab={tab} params={params} selectTab={selectTab} />}
        {tab === 'overview' ? <CustomerOverview customerId={customerId} projectsAllowed={projectsAllowed} channelsAllowed={channelsAllowed} />
          : tab === 'contacts' ? <CustomerContacts customerId={customerId} requestToken={requestToken} onTotalChange={onTotalChange} />
          : tab === 'follow-ups' ? <CustomerFollowUps customerId={customerId} requestToken={requestToken}
              channels={channelsAllowed ? channels : null} onTotalChange={onTotalChange} />
          : tab === 'projects' && !projectsAllowed ? (
            session.status === 'pending' ? <PendingRegion minHeight={144}>{t('customers.loading')}</PendingRegion>
              : <Alert color="orange">{t('customers.forbidden')}</Alert>
          ) : <CustomerRelatedRecords key={tab} customerId={customerId} kind={tab} onTotalChange={onTotalChange} />}
      </IconTabs>
    </CustomerActionSlot.Provider>
  )
}
