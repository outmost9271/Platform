import { mdiCalendarTodayOutline, mdiCalendarWeekOutline, mdiTicketConfirmationOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { DailyReportSection } from '@Features/dailyReports'
import { TicketSection, readTicketFilters, writeTicketFilters } from '@Features/serviceTickets'
import { usePageTitle } from '@App/navigation/usePageTitle'

export default function Reports() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const { ticketId } = useParams()
  const navigate = useNavigate()
  const tabs = [
    { tabKey: 'daily', label: t('common.tab.daily_reports'), icon: mdiCalendarTodayOutline },
    { tabKey: 'weekly', label: t('common.tab.weekly_reports'), icon: mdiCalendarWeekOutline },
    { tabKey: 'service-tickets', label: t('common.tab.service_tickets'), icon: mdiTicketConfirmationOutline },
  ]
  const selected = ticketId ? 'service-tickets' : searchParams.get('section')
  const active = Math.max(0, tabs.findIndex((tab) => tab.tabKey === selected))
  usePageTitle(tabs[active].label)

  return (
    <WorkspacePage
      title={t('common.tab.reporting')}
      navigation={{
        tabs,
        active,
        onTabChange: (_, key) => {
          if (key === tabs[active].tabKey) return
          const next = new URLSearchParams()
          if (key !== 'daily') next.set('section', key)
          if (!ticketId) {
            const filters = writeTicketFilters(readTicketFilters(searchParams))
            filters.forEach((value, name) => next.set(name, value))
          }
          void navigate({ pathname: '/reports', search: next.toString() })
        },
      }}
    >
      {tabs[active].tabKey === 'daily' && <DailyReportSection />}
      {selected === 'service-tickets' && <TicketSection ticketId={ticketId} />}
    </WorkspacePage>
  )
}
