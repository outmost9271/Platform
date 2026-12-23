import { Group, Skeleton, Stack, Text, Title } from '@mantine/core'
import { mdiCalendarSearch, mdiFileDocumentOutline, mdiMapMarkerOutline, mdiMonitor } from '@mdi/js'
import { type ReactNode, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { Empty } from '@Shared/ui/Empty'
import { AppSelect } from '@Shared/ui/AppSelect'
import { ListFooter } from '@Shared/ui/ListFooter'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import type { FollowUpFocus } from '../hooks/useFollowUpNavigation'
import { TicketLoadError } from './TicketFeedback'
import { TicketMore, TicketStamp } from './TicketPresentation'
import { TicketIcon } from './TicketVisuals'
import type { FollowUp, FollowUpDates, FollowUpList } from '../api/serviceTicketsApi'
import styles from '../TicketDetails.module.css'

export function FollowUpTimeline({ count, dates, goToFollowUp, addAction, data, error, refresh, setPage, active, locked, focused, onEdit, onDelete }: {
  count: number; dates?: FollowUpDates; goToFollowUp: (id: string) => void; addAction?: ReactNode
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
  return <Stack gap="lg">
    <WorkspaceToolbar className={styles.timelineHeader} actions={addAction}>
      <Title order={2} fz="var(--app-section-title-size)" id="ticket-follow-up-heading" tabIndex={-1}>
        {t('serviceTickets.follow_ups')} <Text span inherit c="dimmed" fw={500}>({count})</Text>
      </Title>
      {count > 1 && <AppSelect appearance="toolbar" searchable value={null} w="12rem" disabled={!dates}
        aria-label={t('serviceTickets.locate_date')} placeholder={t('serviceTickets.locate_date')}
        leftSection={<TicketIcon path={mdiCalendarSearch} size={.8} />} nothingFoundMessage={t('serviceTickets.no_options')}
        data={dates?.items.map(({ date, followUpId }) => ({ value: followUpId, label: date })).reverse() ?? []}
        onChange={(id) => { if (id) goToFollowUp(id) }} />}
    </WorkspaceToolbar>
    {Boolean(error) && <TicketLoadError retry={refresh} />}
    {!error && !data && <PendingRegion minHeight={110}><Skeleton height={110} /></PendingRegion>}
    {data && (data.total === 0 ? (
      <Empty appearance="panel" mdiPath={mdiFileDocumentOutline}
        title={t('serviceTickets.no_follow_up_history')} description={active ? t('serviceTickets.completion_needs_follow_up') : undefined} />
    ) : <>
      <ol className={styles.events} aria-label={t('serviceTickets.follow_ups')} aria-description={t('serviceTickets.sort_follow_up')}>
        {data.items.map((item) => <li className={styles.event} key={item.id} id={`follow-up-${item.id}`} tabIndex={-1}>
          <div className={styles.day}>
            <Title order={3} size="h5"><time dateTime={item.followUpDate}>{item.followUpDate}</time></Title>
            <Text size="sm" c="dimmed">{item.timeSlots.map((slot) => t(`serviceTickets.${slot}`)).join(' / ')}</Text>
          </div>
          <Stack miw={0} gap={8}>
            <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
              <Group gap="sm" mih={28}>
                <Group gap={6} wrap="nowrap" className={styles.method}>
                  <TicketIcon path={item.handlingMethod === 'remote' ? mdiMonitor : mdiMapMarkerOutline} size={.75} />
                  <span>{t(`serviceTickets.${item.handlingMethod}`)}</span>
                </Group>
                {item.travelHours !== null && <Text size="sm" c="dimmed">{t('serviceTickets.travel_label')} {t('serviceTickets.hours', { count: item.travelHours })}</Text>}
              </Group>
              {active && <TicketMore scope="follow-up" label={`${t('serviceTickets.follow_up_actions')} ${item.followUpDate}`}
                edit={() => onEdit(item)} remove={() => onDelete(item)} disabled={locked} />}
            </Group>
            <Text className={styles.prose}>{item.content}</Text>
            <div className={styles.metadata}>
              <TicketStamp label={t('serviceTickets.author')} name={item.authorName} date={item.createdAt} />
              {item.modifiedAt && <TicketStamp label={t('serviceTickets.modified')} name={item.modifiedByName} date={item.modifiedAt} />}
            </div>
          </Stack>
        </li>)}
      </ol>
      {data.total > data.pageSize && <ListFooter total={data.total} pageSize={data.pageSize} page={data.page} onPageChange={setPage}>
        {t('serviceTickets.follow_up_count', { count: data.total })}
      </ListFooter>}
    </>)}
  </Stack>
}
