import { Alert, Skeleton, Stack } from '@mantine/core'
import { mdiClipboardListOutline, mdiTicketConfirmationOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useLayoutEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { IconTabs } from '@Components/IconTabs'
import { WithNavBar } from '@Components/WithNavbar'
import { ReportsWorkspace } from '@Components/reports/DailyReports'
import { nextReportListMode, readReportListMode, type ReportListMode } from '@Components/reports/reportModes'
import { ServiceTicketsWorkspace } from '@Components/serviceTickets/ServiceTicketsWorkspace'
import { TicketDetails } from '@Components/serviceTickets/TicketDetails'
import { clearTicketDrafts, setTicketDraftOwner } from '@Components/serviceTickets/ticketDrafts'
import { usePageTitle } from '@Hooks/usePageTitle'
import { useUser } from '@Hooks/useUser'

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
          style={{ justifyContent: 'flex-end' }}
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
              const next = new URLSearchParams(current)
              next.delete('ticket')
              if (key === 'service-tickets') next.set('section', key)
              else {
                next.delete('section')
                next.set('tab', 'all')
              }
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
              onToggleList={() => setMode('tab', nextReportListMode[listMode])}
              onSelectComposerMode={(mode) => setMode('compose', mode)}
            />
          )}
        </IconTabs>
      </Stack>
    </WithNavBar>
  )
}

function TicketSection({ ticketId }: { ticketId?: string }) {
  const { t } = useTranslation()
  const { user, error } = useUser()
  const current = user?.userId
  const [lastOwner, setLastOwner] = useState(current)
  if (current && lastOwner !== current) setLastOwner(current)
  const owner = current ?? lastOwner
  useLayoutEffect(() => {
    if (owner) setTicketDraftOwner(owner)
    if (error) clearTicketDrafts()
  }, [owner, error])
  if (owner) return ticketId ? <TicketDetails key={`${owner}:${ticketId}`} owner={owner} id={ticketId} />
    : <ServiceTicketsWorkspace key={owner} owner={owner} />
  if (!error) return <Skeleton h={120} />
  return <Alert>{t('serviceTickets.login')} <Link to="/account/login">{t('serviceTickets.login_again')}</Link></Alert>
}
