import { Alert, Badge, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core'
import { mdiCalendarSearch, mdiChevronDown, mdiChevronUp, mdiFileDocumentOutline, mdiHistory, mdiMapMarkerOutline, mdiMonitor } from '@mdi/js'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty } from '@Components/Empty'
import { AppSelect } from '@Components/ui/AppSelect'
import { ListFooter } from '@Components/ui/ListFooter'
import { PendingRegion } from '@Components/ui/PendingRegion'
import type { FollowUpFocus } from './useFollowUpNavigation'
import { TicketLoadError } from './TicketFeedback'
import { TicketMore, ticketTime } from './TicketPresentation'
import { TicketIcon } from './TicketVisuals'
import type { FollowUp, FollowUpDates, FollowUpList, LifecycleHistory, Ticket } from './serviceTicketsApi'
import styles from './TicketDetails.module.css'

function TicketStamp({ name, date }: { name: string | null; date: string }) {
  const { t } = useTranslation()
  return <span>{name && `${name} · `}<time dateTime={date}>{ticketTime(date)}</time> {t('serviceTickets.beijing')}</span>
}

export function FollowUpTimeline({ count, dates, goToFollowUp, data, error, refresh, setPage, active, locked, focused, onEdit, onDelete }: {
  count: number; dates?: FollowUpDates; goToFollowUp: (id: string) => void
  data?: FollowUpList; error: unknown; refresh: () => unknown; setPage: (page: number) => void
  active: boolean; locked: boolean; focused: FollowUpFocus | null; onEdit: (item: FollowUp) => void; onDelete: (item: FollowUp) => void
}) {
  const { t } = useTranslation()
  useEffect(() => {
    if (!data || !focused || data.page !== focused.page || BigInt(data.ticketVersion) < BigInt(focused.version)) return
    if (!focused.consume() || document.querySelector('[data-dialog-layer]')) return
    const node = document.getElementById(`follow-up-${focused.id}`)
    if (node) {
      node.focus({ preventScroll: true })
      // Center short entries, but keep the date and first line visible for a long note.
      node.scrollIntoView({ block: node.offsetHeight > window.innerHeight * .75 ? 'start' : 'center' })
    }
  }, [data, focused])
  return <Stack gap="sm">
    <Group justify="space-between" gap="xs" className={styles.timelineHeader}>
      <Title order={2} size="h4" id="ticket-follow-up-heading" tabIndex={-1}>
        {t('serviceTickets.follow_ups')} <Text span inherit c="dimmed" fw={500}>({count})</Text>
      </Title>
      {count > 1 && <AppSelect appearance="toolbar" searchable value={null} w="12rem" disabled={!dates}
        aria-label={t('serviceTickets.locate_date')} placeholder={t('serviceTickets.locate_date')}
        leftSection={<TicketIcon path={mdiCalendarSearch} size={.8} />} nothingFoundMessage={t('serviceTickets.no_options')}
        data={dates?.items.map(({ date, followUpId }) => ({ value: followUpId, label: date })).reverse() ?? []}
        onChange={(id) => { if (id) goToFollowUp(id) }} />}
    </Group>
    {Boolean(error) && <TicketLoadError retry={refresh} />}
    {!error && !data && <PendingRegion minHeight={110}><Skeleton height={110} /></PendingRegion>}
    {data && (data.total === 0 ? (
      <Empty className={styles.empty} mdiPath={mdiFileDocumentOutline} iconSize={2} gap="xs" fontSize="sm"
        title={t('serviceTickets.no_follow_up_history')} description={active ? t('serviceTickets.completion_needs_follow_up') : undefined} />
    ) : <>
      <ol className={styles.events} aria-label={t('serviceTickets.follow_ups')} aria-description={t('serviceTickets.sort_follow_up')}>
        {data.items.map((item) => <li className={styles.event} key={item.id} id={`follow-up-${item.id}`} tabIndex={-1}>
          <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
            <Group gap="xs" mih={28}>
              <Title order={3} size="h5"><time dateTime={item.followUpDate}>{item.followUpDate}</time></Title>
              <Text size="sm">{item.timeSlots.map((slot) => t(`serviceTickets.${slot}`)).join(' / ')}</Text>
              <Badge variant="light" color={item.handlingMethod === 'remote' ? 'gray' : undefined}
                leftSection={<TicketIcon path={item.handlingMethod === 'remote' ? mdiMonitor : mdiMapMarkerOutline} size={.6} />}>
                {t(`serviceTickets.${item.handlingMethod}`)}
              </Badge>
              {item.travelHours !== null && <Text size="xs" c="dimmed">{t('serviceTickets.travel_label')} {t('serviceTickets.hours', { count: item.travelHours })}</Text>}
            </Group>
            {active && <TicketMore scope="follow-up" label={`${t('serviceTickets.follow_up_actions')} ${item.followUpDate}`}
              edit={() => onEdit(item)} remove={() => onDelete(item)} disabled={locked} />}
          </Group>
          <Text className={styles.prose} my={6}>{item.content}</Text>
          <div className={styles.metadata}>
            <span>{t('serviceTickets.author')}: <TicketStamp name={item.authorName} date={item.createdAt} /></span>
            {item.modifiedAt && <span>{t('serviceTickets.modified')}: <TicketStamp name={item.modifiedByName} date={item.modifiedAt} /></span>}
          </div>
        </li>)}
      </ol>
      {data.total > data.pageSize && <ListFooter total={data.total} pageSize={data.pageSize} page={data.page} onPageChange={setPage}>
        {t('serviceTickets.follow_up_count', { count: data.total })}
      </ListFooter>}
    </>)}
  </Stack>
}

export function TicketLifecycleHistory({ data, error, refresh, open, setOpen, setPage, ticket }: {
  data?: LifecycleHistory; error: unknown; refresh: () => Promise<unknown>; open: boolean; setOpen: (open: boolean) => void
  setPage: (page: number) => void; ticket: Ticket
}) {
  const { t } = useTranslation()
  return <section className={styles.history} aria-label={t('serviceTickets.history')}>
    <dl className={styles.audit}>
      <dt>{t('serviceTickets.created')}</dt>
      <dd><TicketStamp name={ticket.creatorName} date={ticket.createdAt} /></dd>
      {ticket.modifiedByName && <>
        <dt>{t('serviceTickets.modified')}</dt>
        <dd><TicketStamp name={ticket.modifiedByName} date={ticket.modifiedAt} /></dd>
      </>}
    </dl>
    <Button variant="subtle" size="compact-sm" leftSection={<TicketIcon path={mdiHistory} size={.75} />}
      rightSection={<TicketIcon path={open ? mdiChevronUp : mdiChevronDown} size={.7} />}
      onClick={() => setOpen(!open)} aria-controls="ticket-history" aria-expanded={open}>
      {t(open ? 'serviceTickets.hide_history' : 'serviceTickets.view_history')}
    </Button>
    <div id="ticket-history" hidden={!open}>
      {open && <Stack gap="sm" mt="sm">
        {Boolean(error) && <TicketLoadError retry={() => void refresh().catch(() => {})} />}
        {!error && !data && <PendingRegion minHeight={70}><Skeleton height={70} /></PendingRegion>}
        {data?.items.length === 0 && <Text size="sm" c="dimmed">{t('serviceTickets.empty_history')}</Text>}
        {data && data.items.length > 0 && <>
          {data.ticketVersion !== ticket.version && <Alert color="yellow">{t('serviceTickets.external_change')}</Alert>}
          <ol className={styles.events}>{data.items.map((event, index) => <li className={styles.event} key={event.id}>
            <Group gap={6} mih={28}>
              <Text fw={600} size="sm">{t(event.type === 'completed' ? 'serviceTickets.event_completed' : 'serviceTickets.event_reopened')}</Text>
              <Text size="xs" c="dimmed"><TicketStamp name={event.actorName} date={event.occurredAt} /></Text>
            </Group>
            {ticket.completedAt && event.type === 'completed' && index === 0 && data.page === 1
              ? <Button component="a" href="#ticket-completion" variant="subtle" size="compact-sm">{t('serviceTickets.view_completion')}</Button>
              : <Text size="sm" className={styles.prose}>{event.details}</Text>}
          </li>)}</ol>
          <ListFooter appearance="compact" total={data.total} page={data.page} onPageChange={setPage}>
            {t('serviceTickets.history_total', { count: data.total })}
          </ListFooter>
        </>}
      </Stack>}
    </div>
  </section>
}
