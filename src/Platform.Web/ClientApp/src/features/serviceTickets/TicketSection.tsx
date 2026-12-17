import { Alert, Skeleton } from '@mantine/core'
import { useLayoutEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useUser } from '@App/session/useUser'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { ServiceTicketsWorkspace } from './ServiceTicketsWorkspace'
import { TicketDetails } from './TicketDetails'
import { clearTicketDrafts, setTicketDraftOwner } from './public/session'

export function TicketSection({ ticketId }: { ticketId?: string }) {
  const { t } = useTranslation()
  const { user, error } = useUser()
  const expired = error?.status === 401 || error?.status === 403
  const owner = expired ? undefined : user?.userId
  useLayoutEffect(() => {
    if (expired) clearTicketDrafts()
    else if (owner) setTicketDraftOwner(owner)
  }, [owner, expired])
  if (owner) return ticketId ? <TicketDetails key={`${owner}:${ticketId}`} owner={owner} id={ticketId} />
    : <ServiceTicketsWorkspace key={owner} owner={owner} />
  if (!error) return <PendingRegion minHeight={120}><Skeleton h={120} /></PendingRegion>
  return <Alert>{t('serviceTickets.login')} <Link to="/account/login">{t('serviceTickets.login_again')}</Link></Alert>
}
