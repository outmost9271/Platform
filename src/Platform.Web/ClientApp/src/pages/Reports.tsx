import { mdiClipboardListOutline, mdiTicketConfirmationOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { TicketSection, readTicketFilters, writeTicketFilters } from '@Features/serviceTickets'
import { usePageTitle } from '@App/navigation/usePageTitle'

export default function Reports() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { ticketId } = useParams()
  const navigate = useNavigate()
  const serviceTickets = Boolean(ticketId) || searchParams.get('section') === 'service-tickets'
  const title = t('common.tab.reports')
  usePageTitle(serviceTickets ? t('common.tab.service_tickets') : title)

  return (
    <WorkspacePage
      title={t('common.tab.reporting')}
      navigation={{
        active: serviceTickets ? 1 : 0,
        tabs: [
          { tabKey: 'reports', label: title, icon: mdiClipboardListOutline },
          { tabKey: 'service-tickets', label: t('common.tab.service_tickets'), icon: mdiTicketConfirmationOutline },
        ],
        onTabChange: (_, key) => {
          if (ticketId) {
            if (key !== 'service-tickets') void navigate('/reports')
            return
          }
          setSearchParams(writeTicketFilters(readTicketFilters(searchParams), key === 'service-tickets'))
        },
      }}
    >
      {serviceTickets && <TicketSection ticketId={ticketId} />}
    </WorkspacePage>
  )
}
