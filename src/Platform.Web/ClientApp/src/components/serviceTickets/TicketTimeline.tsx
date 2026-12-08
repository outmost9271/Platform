import { Alert, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { ListFooter } from '@Components/ui/ListFooter'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { loadModule } from '@Utils/ModuleApi'
import { TicketLoadError } from './TicketFeedback'
import { TicketMore, ticketTime } from './TicketPresentation'
import { type FollowUp, type FollowUpList, type LifecycleHistory } from './serviceTicketsApi'
import styles from './TicketWorkspace.module.css'

export function FollowUpTimeline({ data, error, refresh, setPage, active, locked, focused, onEdit, onDelete }: {
  data?: FollowUpList; error: unknown; refresh: () => unknown; setPage: (page: number) => void
  active: boolean; locked: boolean; focused: string | null; onEdit: (item: FollowUp) => void; onDelete: (item: FollowUp) => void
}) {
  const { t } = useTranslation()
  useEffect(() => {
    if (!data || !focused) return
    const node = document.getElementById(`follow-up-${focused}`)
    if (node) { node.focus({ preventScroll: true }); node.scrollIntoView({ block: 'center' }) }
  }, [data, focused])
  return <Stack gap="sm">
    {Boolean(error) && <TicketLoadError retry={refresh} />}
    {!error && !data && <Skeleton height={85} />}
    {data && (data.total === 0 ? <Text c="dimmed">{t('serviceTickets.no_follow_up_history')}</Text> : <>
      <RecordList aria-label={t('serviceTickets.follow_ups')}>
        {data.items.map((item) => <RecordListItem className={styles.followUp} key={item.id} id={`follow-up-${item.id}`} tabIndex={-1}>
          <Stack gap="xs">
            <Group justify="space-between" align="flex-start">
              <Stack gap={0}>
                <Title order={3} size="h5">{item.followUpDate} · {item.timeSlots.map((slot) => t(`serviceTickets.${slot}`)).join(' / ')} · {t(`serviceTickets.${item.handlingMethod}`)}
                  {item.travelHours !== null && ` · ${t('serviceTickets.travel_label')} ${t('serviceTickets.hours', { count: item.travelHours })}`}</Title>
                <Text size="xs" c="dimmed">{t('serviceTickets.author')}: {item.authorName} · {ticketTime(item.createdAt)} {t('serviceTickets.beijing')}
                  {item.modifiedAt && ` · ${t('serviceTickets.modified')}: ${item.modifiedByName} · ${ticketTime(item.modifiedAt)} ${t('serviceTickets.beijing')}`}</Text>
              </Stack>
              {active && <TicketMore label={`${t('serviceTickets.follow_up_actions')} ${item.followUpDate}`} edit={() => onEdit(item)} remove={() => onDelete(item)} disabled={locked} />}
            </Group>
            <Text className={styles.prose}>{item.content}</Text>
          </Stack>
        </RecordListItem>)}
      </RecordList>
      <ListFooter total={data.total} page={data.page} onPageChange={setPage}>{t('serviceTickets.follow_up_count', { count: data.total })}</ListFooter>
    </>)}
  </Stack>
}

export function TicketLifecycleHistory({ url, version, completed, onMismatch }: { url: string; version: string; completed: boolean; onMismatch: () => unknown }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(1)
  const { data, error, mutate } = useSWR(open ? `${url}/history?page=${page}` : null, loadModule<LifecycleHistory>, { shouldRetryOnError: false })
  useEffect(() => { if (data && data.ticketVersion !== version) onMismatch() }, [version, data, onMismatch])
  return <Stack gap="sm" className={styles.section}>
    <Group justify="space-between">
      <Title order={2} size="h4">{t('serviceTickets.history')}</Title>
      <Button variant="subtle" onClick={() => setOpen(!open)} aria-expanded={open}>{t(open ? 'serviceTickets.collapse' : 'serviceTickets.view_history')}</Button>
    </Group>
    {open && <>
      {error && <TicketLoadError retry={() => void mutate().catch(() => {})} />}
      {!error && !data && <Skeleton height={70} />}
      {!error && data?.items.length === 0 && <Text c="dimmed">{t('serviceTickets.empty_history')}</Text>}
      {data && data.items.length > 0 && <>
        {data.ticketVersion !== version && <Alert color="yellow">{t('serviceTickets.external_change')}</Alert>}
        <RecordList>{data.items.map((event, index) => <RecordListItem className={styles.followUp} key={event.id}>
          <Title order={3} size="h5">{t(event.type === 'completed' ? 'serviceTickets.event_completed' : 'serviceTickets.event_reopened')}</Title>
          <Text size="xs" c="dimmed">{event.actorName} · {ticketTime(event.occurredAt)} {t('serviceTickets.beijing')}</Text>
          {completed && event.type === 'completed' && index === 0 && data.page === 1
            ? <Button component="a" href="#ticket-completion" variant="subtle" size="compact-sm">{t('serviceTickets.view_completion')}</Button>
            : <Text className={styles.prose}>{event.details}</Text>}
        </RecordListItem>)}</RecordList>
        <ListFooter total={data.total} page={data.page} onPageChange={setPage}>{t('serviceTickets.history_total', { count: data.total })}</ListFooter>
      </>}
    </>}
  </Stack>
}
