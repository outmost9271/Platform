import { Skeleton } from '@mantine/core'
import { useLayoutEffect } from 'react'
import { useUser } from '@App/session/useUser'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { ServiceTicketsWorkspace } from './ServiceTicketsWorkspace'
import { TicketDetails } from './TicketDetails'
import { TicketLoginNotice } from './components/TicketFeedback'
import { clearTicketDrafts, setTicketDraftOwner } from './public/session'

export function TicketSection({ ticketId }: { ticketId?: string }) {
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
  return <TicketLoginNotice />
}
