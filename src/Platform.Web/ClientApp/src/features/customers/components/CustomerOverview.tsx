import { Button, Popover, SegmentedControl, SimpleGrid, Stack, Text, UnstyledButton } from '@mantine/core'
import {
  mdiAccountMultipleOutline, mdiCalendarRangeOutline, mdiChevronRight, mdiCurrencyCny,
  mdiFolderOutline, mdiInformationOutline, mdiMessageTextOutline, mdiTicketOutline,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useSearchParams } from 'react-router'
import { loadModule } from '@Shared/api/moduleApi'
import { WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { DateField } from '@Shared/ui/DateField'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { formatMoney } from '@Shared/utils/currency'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { useCustomerResource } from '../hooks/useCustomerResource'
import { customRange } from '../model/customerDrill'
import {
  customerParams, metricParams, overviewScope, overviewUrl, periods,
  type CustomerOverviewData, type OpenMetric, type OverviewScope, type Range,
} from '../model/customerOverview'
import { CustomerPanelActions } from './CustomerPanelActions'
import { OverviewBreakdowns } from './OverviewBreakdowns'
import styles from './CustomerOverview.module.css'

function RangeDialog({ range, apply, close }: { range: Range; apply: (range: Range) => void; close: () => void }) {
  const { t } = useTranslation()
  const [from, setFrom] = useState<string | null>(range.from)
  const [to, setTo] = useState<string | null>(range.to)
  const selected = customRange(from, to)
  const fields = { required: true, minDate: '0001-01-02', maxDate: '9999-12-30', valueFormat: 'YYYY-MM-DD' }
  return (
    <DraggableModal opened size="md" title={t('customers.overview.customTitle')} onClose={close}>
      <form onSubmit={(event) => { event.preventDefault(); if (selected) apply(selected) }}>
        <Stack>
          <SimpleGrid cols={2}>
            <DateField {...fields} data-autofocus label={t('customers.overview.from')} value={from} onChange={setFrom} />
            <DateField {...fields} label={t('customers.overview.to')} value={to} onChange={setTo}
              error={!selected && t('customers.overview.invalidRange')} />
          </SimpleGrid>
          <FormActions onCancel={close} cancelLabel={t('common.modal.cancel')}
            submitDisabled={!selected} submitLabel={t('customers.overview.apply')} />
        </Stack>
      </form>
    </DraggableModal>
  )
}

function PeriodTools({ scope, change }: { scope: OverviewScope; change: (scope: OverviewScope) => void }) {
  const { t } = useTranslation()
  const today = getBusinessToday()
  const [editing, setEditing] = useState(false)
  const range = scope.range && `${scope.range.from} – ${scope.range.to}`
  return (
    <WorkspaceToolbar className={styles.period} role="group" aria-label={t('customers.overview.period')}>
      <SegmentedControl aria-label={t('customers.overview.period')} value={scope.period} h="var(--app-toolbar-field-size)"
        data={periods.map((value) => ({ value, label: t(`customers.overview.${value}`) }))}
        onChange={(period) => {
          if (period === 'custom') setEditing(true)
          else change(overviewScope(new URLSearchParams({ period }), today))
        }} />
      {scope.period === 'custom' ? (
        <Button variant="subtle" leftSection={<Icon path={mdiCalendarRangeOutline} size={0.8} aria-hidden />}
          onClick={() => setEditing(true)} aria-haspopup="dialog">{range}</Button>
      ) : range && <Text size="sm" c="dimmed">{range}</Text>}
      {editing && <RangeDialog range={scope.range ?? { from: `${today.slice(0, 7)}-01`, to: today }}
        close={() => setEditing(false)} apply={(range) => { setEditing(false); change({ period: 'custom', range }) }} />}
    </WorkspaceToolbar>
  )
}

function Summary({ data, open }: { data: CustomerOverviewData; open: OpenMetric }) {
  const { t } = useTranslation()
  const metrics = [
    { id: 'contacts', tab: 'contacts', value: data.contacts.total, icon: mdiAccountMultipleOutline },
    ...(data.projects ? [
      { id: 'projects', tab: 'projects', value: data.projects.total, icon: mdiFolderOutline },
      { id: 'amount', tab: 'projects', value: formatMoney(data.projects.amount), icon: mdiCurrencyCny },
    ] as const : []),
    { id: 'tickets', tab: 'tickets', value: data.tickets.total, icon: mdiTicketOutline },
    { id: 'history', tab: 'follow-ups', value: data.followUps.total, icon: mdiMessageTextOutline },
  ] as const
  return (
    <div className={styles.summary} data-projects={!!data.projects}>
      {metrics.map(({ id, tab, value, icon }) => (
        <UnstyledButton type="button" className={styles.metric} key={id} onClick={() => open({ tab })}
          aria-label={t(`customers.overview.open.${id}`)} aria-describedby={`customer-metric-${id}`}>
          <span className={styles.metricLabel}>
            <Icon path={icon} size={0.85} aria-hidden />{t(`customers.overview.labels.${id}`)}
            <Icon path={mdiChevronRight} size={0.75} aria-hidden />
          </span>
          <span id={`customer-metric-${id}`} className={styles.value}>{value}</span>
        </UnstyledButton>
      ))}
    </div>
  )
}

async function loadOverview(url: string) {
  const result = await loadModule<CustomerOverviewData>(url)
  if (!result?.contacts || !result.tickets || !result.followUps || !result.today) throw new Error('Invalid customer overview')
  return result
}

export function CustomerOverview({ customerId, projectsAllowed, channelsAllowed }: {
  customerId: string; projectsAllowed: boolean; channelsAllowed: boolean
}) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const scope = overviewScope(params, getBusinessToday())
  const resource = useCustomerResource(overviewUrl(customerId, scope.range), loadOverview, { customerId, pageState: () => 'ready' })
  const data = resource.data && (projectsAllowed ? resource.data : { ...resource.data, projects: null })
  const open: OpenMetric = (metric) => setParams(metricParams(customerId, scope, metric), { state })
  return (
    <Stack gap="md" className={styles.board} aria-busy={resource.isValidating}>
      <CustomerPanelActions>
        <Popover width={350} position="bottom-end" withArrow shadow="md">
          <Popover.Target>
            <Button h="var(--app-toolbar-field-size)" variant="subtle" color="gray" leftSection={<Icon path={mdiInformationOutline} size={0.8} aria-hidden />}>
              {t('customers.overview.rules')}
            </Button>
          </Popover.Target>
          <Popover.Dropdown>
            <Stack gap="xs">
              <Text size="sm">{t('customers.overview.dateRule')}</Text>
              {data?.projects && <Text size="sm">{t('customers.overview.projectRule')} {t('customers.overview.winRule')}</Text>}
              <Text size="sm">{t('customers.overview.ticketRule')}</Text>
            </Stack>
          </Popover.Dropdown>
        </Popover>
        <RefreshButton label={t('common.button.refresh')} loading={resource.isValidating}
          onClick={() => void resource.mutate().catch(() => {})} />
      </CustomerPanelActions>
      <PeriodTools scope={scope} change={(next) => setParams(customerParams(customerId, next), { replace: true, state })} />
      {resource.notice}
      {resource.phase === 'pending' && <WorkspacePending />}
      {data && <>
        <Summary data={data} open={open} />
        <OverviewBreakdowns data={data} range={scope.range} open={open} channelsAllowed={channelsAllowed} />
      </>}
    </Stack>
  )
}
