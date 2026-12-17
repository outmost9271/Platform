import { Stack } from '@mantine/core'
import { mdiClipboardListOutline, mdiTicketConfirmationOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { IconTabs } from '@Components/IconTabs'
import { WithNavBar } from '@Components/WithNavbar'
import { ReportsWorkspace } from '@Components/reports/DailyReports'
import { readReportListMode, type ReportListMode } from '@Components/reports/reportModes'
import { TicketSection, readTicketFilters, writeTicketFilters } from '@Features/serviceTickets'
import { usePageTitle } from '@Hooks/usePageTitle'

export default function Reports() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const listMode = readReportListMode(searchParams.get('tab'))
  const composerMode = searchParams.get('compose') === 'weekly' ? 'weekly' : 'daily'
  const { ticketId } = useParams()
  const navigate = useNavigate()
  const serviceTickets = Boolean(ticketId) || searchParams.get('section') === 'service-tickets'
  const title = t('common.tab.reports')
  usePageTitle(serviceTickets ? t('common.tab.service_tickets') : title)

  const setMode = (key: 'tab' | 'compose', mode: ReportListMode) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      if (mode === 'daily') next.delete(key)
      else next.set(key, mode)
      return next
    })
  }

  return (
    <WithNavBar width="90%">
      <Stack pt="md">
        <IconTabs
          withIcon
          active={serviceTickets ? 1 : 0}
          aria-label={t('common.tab.reporting')}
          tabs={[
            { tabKey: 'reports', label: title, icon: <Icon path={mdiClipboardListOutline} size={1} /> },
            {
              tabKey: 'service-tickets',
              label: t('common.tab.service_tickets'),
              icon: <Icon path={mdiTicketConfirmationOutline} size={1} />,
            },
          ]}
          onTabChange={(_, key) => {
            if (ticketId) {
              if (key !== 'service-tickets') void navigate('/reports?tab=all')
              return
            }
            setSearchParams((current) => {
              if (key === 'service-tickets') return writeTicketFilters(readTicketFilters(current), true)
              const next = new URLSearchParams(current)
              next.delete('ticket')
              next.delete('section')
              next.set('tab', 'all')
              return next
            })
          }}
        >
          {serviceTickets ? (
            <TicketSection ticketId={ticketId} />
          ) : (
            <ReportsWorkspace
              listMode={listMode}
              composerMode={composerMode}
              onSelectListMode={(mode) => setMode('tab', mode)}
              onSelectComposerMode={(mode) => setMode('compose', mode)}
            />
          )}
        </IconTabs>
      </Stack>
    </WithNavBar>
  )
}
