import { Alert, Badge, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core'
import { mdiFileDocumentOutline, mdiHistory } from '@mdi/js'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { ListFooter } from '@Components/ui/ListFooter'
import { loadModule } from '@Utils/ModuleApi'
import { TicketLoadError } from './TicketFeedback'
import { TicketMore, ticketTime } from './TicketPresentation'
import { Empty } from '@Components/Empty'
import { TicketIcon, TicketPanel } from './TicketVisuals'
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
    {data && (data.total === 0 ? <Empty appearance="compact" className={styles.emptyPanel} mdiPath={mdiFileDocumentOutline} title={t('serviceTickets.no_follow_up_history')} /> : <>
      <ol className={styles.eventList} aria-label={t('serviceTickets.follow_ups')}>
        {data.items.map((item) => <li className={styles.followUp} key={item.id} id={`follow-up-${item.id}`} tabIndex={-1}>
          <Stack gap={6}>
            <Group justify="space-between" align="flex-start">
              <div>
                <Group gap={7}>
                  <Title order={3} className={`${styles.eventTitle} ${styles.eventDate}`} size="h5">{item.followUpDate}</Title>
                  <Text size="sm">{item.timeSlots.map((slot) => t(`serviceTickets.${slot}`)).join(' / ')}</Text>
                  <Badge variant="light" size="md" color={item.handlingMethod === 'remote' ? 'gray' : undefined}>{t(`serviceTickets.${item.handlingMethod}`)}</Badge>
                  {item.travelHours !== null && <Text size="xs" c="dimmed">{t('serviceTickets.travel_label')} {t('serviceTickets.hours', { count: item.travelHours })}</Text>}
                </Group>
                <Text size="xs" c="dimmed" className={styles.eventMeta}>{t('serviceTickets.author')}: {item.authorName} · {ticketTime(item.createdAt)} {t('serviceTickets.beijing')}
                  {item.modifiedAt && ` · ${t('serviceTickets.modified')}: ${item.modifiedByName} · ${ticketTime(item.modifiedAt)} ${t('serviceTickets.beijing')}`}</Text>
              </div>
              {active && <TicketMore scope="follow-up" label={`${t('serviceTickets.follow_up_actions')} ${item.followUpDate}`} edit={() => onEdit(item)} remove={() => onDelete(item)} disabled={locked} />}
            </Group>
            <Text size="sm" className={styles.prose}>{item.content}</Text>
          </Stack>
        </li>)}
      </ol>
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
  return <TicketPanel title={t('serviceTickets.history')} icon={mdiHistory}
    aside={<Button variant={open ? 'light' : 'default'} size="compact-sm" leftSection={<TicketIcon path={mdiHistory} size={.7} />}
      onClick={() => setOpen(!open)} aria-expanded={open}>{t(open ? 'serviceTickets.collapse' : 'serviceTickets.view_history')}</Button>}>
    {open && <Stack gap="sm">
      {error && <TicketLoadError retry={() => void mutate().catch(() => {})} />}
      {!error && !data && <Skeleton height={70} />}
      {!error && data?.items.length === 0 && <Text c="dimmed">{t('serviceTickets.empty_history')}</Text>}
      {data && data.items.length > 0 && <>
        {data.ticketVersion !== version && <Alert color="yellow">{t('serviceTickets.external_change')}</Alert>}
        <ol className={styles.eventList}>{data.items.map((event, index) => <li className={styles.followUp} key={event.id}>
          <Title order={3} size="h5" className={styles.eventTitle}>{t(event.type === 'completed' ? 'serviceTickets.event_completed' : 'serviceTickets.event_reopened')}</Title>
          <Text size="xs" c="dimmed">{event.actorName} · {ticketTime(event.occurredAt)} {t('serviceTickets.beijing')}</Text>
          {completed && event.type === 'completed' && index === 0 && data.page === 1
            ? <Button component="a" href="#ticket-completion" variant="subtle" size="compact-sm">{t('serviceTickets.view_completion')}</Button>
            : <Text className={styles.prose}>{event.details}</Text>}
        </li>)}</ol>
        <ListFooter total={data.total} page={data.page} onPageChange={setPage}>{t('serviceTickets.history_total', { count: data.total })}</ListFooter>
      </>}
    </Stack>}
  </TicketPanel>
}
