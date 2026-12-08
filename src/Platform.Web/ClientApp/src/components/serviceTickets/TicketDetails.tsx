import { Alert, Badge, Button, Group, Pagination, Stack, Text, Title } from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR, { useSWRConfig } from 'swr'
import { DraggableModal } from '@Components/DraggableModal'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import classes from '@Styles/RecordList.module.css'
import { TicketActionsMenu } from './TicketActionsMenu'
import { TicketCompletionModal } from './TicketCompletionModal'
import { TicketEditorModal } from './TicketEditorModal'
import { TicketFollowUpForm } from './TicketFollowUpForm'
import { type FollowUp, loadFollowUps, loadProblemLevels, loadTicketDetails, ticketsUrl } from './serviceTicketsApi'

export function TicketDetails({
  id,
  onBack,
  onChanged,
}: {
  id: string
  onBack: () => void
  onChanged: (removed: boolean) => void
}) {
  const { t } = useTranslation()
  const url = `${ticketsUrl}/${id}`
  const { data, error, mutate } = useSWR(url, loadTicketDetails)
  const { data: levels } = useSWR(`${ticketsUrl}/options/problem-levels`, loadProblemLevels)
  const [page, setPage] = useState(1)
  const [editTicket, setEditTicket] = useState(false)
  const [complete, setComplete] = useState(false)
  const [editFollowUp, setEditFollowUp] = useState<FollowUp | null>(null)
  const [savingFollowUp, setSavingFollowUp] = useState(false)
  const followUpUrl = `${url}/follow-ups`
  const followUps = useSWR(data ? `${followUpUrl}?page=${page}` : null, loadFollowUps, { keepPreviousData: false })
  const { mutate: invalidate } = useSWRConfig()
  const ticket = data?.ticket
  const active = Boolean(ticket && !ticket.withdrawnAt && !ticket.completedAt)
  const refreshTicket = () => void mutate().catch(() => {})
  const refreshFollowUps = () => void followUps.mutate().catch(() => {})
  const refreshFirstPage = () => {
    if (page === 1) refreshFollowUps()
    else setPage(1)
  }
  const ticketChanged = (removed: boolean) => {
    if (!removed) refreshTicket()
    onChanged(removed)
  }
  return (
    <Stack gap="lg">
      <Button variant="subtle" onClick={onBack} style={{ alignSelf: 'flex-start' }}>
        {t('serviceTickets.back')}
      </Button>
      {error && (
        <Alert color="red">
          <Text>{t('serviceTickets.load_error')}</Text>
          <Button variant="default" onClick={() => void mutate().catch(() => {})}>
            {t('customers.retry')}
          </Button>
        </Alert>
      )}
      {!data && !error && (
        <Text c="dimmed" role="status">
          {t('customers.loading')}
        </Text>
      )}
      {ticket && data && (
        <>
          <Group justify="space-between">
            <Group gap="xs">
              <Title order={2}>{ticket.customerName}</Title>
              <Badge color={ticket.completedAt ? 'teal' : ticket.withdrawnAt ? 'gray' : 'blue'} variant="light">
                {t(
                  ticket.completedAt
                    ? 'serviceTickets.completed'
                    : ticket.withdrawnAt
                      ? 'serviceTickets.withdrawn'
                      : 'serviceTickets.active'
                )}
              </Badge>
            </Group>
            <Group gap="xs">
              {active && <Button onClick={() => setComplete(true)}>{t('serviceTickets.complete')}</Button>}
              <TicketActionsMenu
                scope="serviceTickets.ticket_actions"
                url={url}
                requestToken={data.requestToken}
                onChanged={ticketChanged}
                onRefresh={refreshTicket}
                actions={[
                  ...(active
                    ? [
                        { label: 'serviceTickets.edit_ticket', open: () => setEditTicket(true) },
                        {
                          label: 'serviceTickets.withdraw_ticket',
                          suffix: 'withdraw',
                          message: 'serviceTickets.withdraw_ticket_note',
                        },
                      ]
                    : ticket.withdrawnAt
                      ? [
                          {
                            label: 'serviceTickets.restore_ticket',
                            suffix: 'restore',
                            message: 'serviceTickets.restore_ticket_note',
                          },
                        ]
                      : [{ label: 'serviceTickets.reopen', suffix: 'reopen', message: 'serviceTickets.reopen_note' }]),
                  {
                    label: 'serviceTickets.delete_ticket',
                    suffix: '',
                    remove: true,
                    danger: true,
                    message: 'serviceTickets.delete_ticket_note',
                  },
                ]}
              />
            </Group>
          </Group>
          {ticket.completedAt && (
            <Stack component="section" gap="xs" aria-label={t('serviceTickets.completion_details')}>
              <Title order={3}>{t('serviceTickets.completion_details')}</Title>
              <Text size="sm" c="dimmed">
                {new Date(ticket.completedAt).toLocaleString()}
              </Text>
              <Text style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{ticket.completionDetails}</Text>
            </Stack>
          )}
          <Stack component="section" aria-label={t('serviceTickets.basic')} gap="xs">
            <Title order={3}>{t('serviceTickets.basic')}</Title>
            <Text>
              {t('serviceTickets.customer')}：{ticket.customerName}
            </Text>
            <Text>
              {t('serviceTickets.contact')}：
              {ticket.contact
                ? [ticket.contact.name, ticket.contact.salutation, ...ticket.contact.phones].filter(Boolean).join(' · ')
                : t('serviceTickets.no_contact')}
            </Text>
            <Text>
              {t('serviceTickets.type')}：{t('serviceTickets.fault')}
            </Text>
            <Text>
              {t('serviceTickets.start_date')}：{ticket.startDate}
            </Text>
          </Stack>
          <Stack component="section" aria-label={t('serviceTickets.fault')} gap="xs">
            <Title order={3}>{t('serviceTickets.fault')}</Title>
            <Group gap="xs">
              <Badge
                color={
                  ticket.faultHandling.problemLevel.startsWith('p1')
                    ? 'red'
                    : ticket.faultHandling.problemLevel.startsWith('p2')
                      ? 'orange'
                      : ticket.faultHandling.problemLevel.startsWith('p3')
                        ? 'blue'
                        : 'gray'
                }
                variant="light"
              >
                {ticket.faultHandling.problemLevel.split('_')[0].toUpperCase()}
              </Badge>
              <Text>
                {levels?.find((level) => level.value === ticket.faultHandling.problemLevel)?.label ??
                  ticket.faultHandling.problemLevel}
              </Text>
            </Group>
            <Text>
              {t('serviceTickets.product_line')}：{ticket.faultHandling.productLineName}
            </Text>
          </Stack>
          <Stack component="section" aria-label={t('serviceTickets.follow_ups')}>
            <Title order={3}>{t('serviceTickets.follow_ups')}</Title>
            {active && (
              <TicketFollowUpForm url={followUpUrl} requestToken={data.requestToken} onSaved={refreshFirstPage} />
            )}
            {followUps.error && (
              <Alert color="red">
                <Text>{t('serviceTickets.load_error')}</Text>
                <Button variant="default" onClick={() => void followUps.mutate().catch(() => {})}>
                  {t('customers.retry')}
                </Button>
              </Alert>
            )}
            {followUps.isLoading && !followUps.data && <Text c="dimmed">{t('customers.loading')}</Text>}
            {followUps.data && (
              <>
                {followUps.data.items.length ? (
                  <RecordList aria-label={t('serviceTickets.follow_ups')}>
                    {followUps.data.items.map((item) => (
                      <RecordListItem key={item.id}>
                        <Stack gap="xs" className={classes.name}>
                          <Text size="sm" fw={500}>
                            {item.followUpDate} · {item.timeSlots.map((slot) => t(`serviceTickets.${slot}`)).join('、')}{' '}
                            ·{' '}
                            {t(item.handlingMethod === 'on_site' ? 'serviceTickets.on_site' : 'serviceTickets.remote')}
                            {item.handlingMethod === 'on_site' &&
                              item.travelHours !== null &&
                              ` · ${t('serviceTickets.travel_label')} ${t('serviceTickets.hours', { count: item.travelHours })}`}
                          </Text>
                          <Text size="sm" c="dimmed">
                            {item.authorName} · {new Date(item.createdAt).toLocaleString()}
                          </Text>
                          {item.withdrawnAt && (
                            <Badge variant="light" color="gray">
                              {t('serviceTickets.withdrawn')}
                            </Badge>
                          )}
                          <Text style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.content}</Text>
                        </Stack>
                        {active && (
                          <Group className={classes.actions}>
                            <TicketActionsMenu
                              scope="serviceTickets.follow_up_actions"
                              url={`${followUpUrl}/${item.id}`}
                              requestToken={data.requestToken}
                              onRefresh={() => {
                                refreshTicket()
                                refreshFollowUps()
                              }}
                              onChanged={(removed) => {
                                if (removed) void invalidate(`${followUpUrl}/dates`).catch(() => {})
                                if (removed && page > 1 && followUps.data?.items.length === 1) setPage(page - 1)
                                else refreshFollowUps()
                              }}
                              actions={[
                                ...(item.withdrawnAt
                                  ? [
                                      {
                                        label: 'serviceTickets.restore_follow_up',
                                        suffix: 'restore',
                                        message: 'serviceTickets.restore_follow_up_note',
                                      },
                                    ]
                                  : [
                                      { label: 'serviceTickets.edit_follow_up', open: () => setEditFollowUp(item) },
                                      {
                                        label: 'serviceTickets.withdraw_follow_up',
                                        suffix: 'withdraw',
                                        message: 'serviceTickets.withdraw_follow_up_note',
                                      },
                                    ]),
                                {
                                  label: 'serviceTickets.delete_follow_up',
                                  suffix: '',
                                  remove: true,
                                  danger: true,
                                  message: 'serviceTickets.delete_follow_up_note',
                                },
                              ]}
                            />
                          </Group>
                        )}
                      </RecordListItem>
                    ))}
                  </RecordList>
                ) : (
                  <Text c="dimmed">
                    {t(active ? 'serviceTickets.no_follow_ups' : 'serviceTickets.no_follow_up_history')}
                  </Text>
                )}
                {followUps.data.total > 30 && (
                  <Pagination value={page} onChange={setPage} total={Math.ceil(followUps.data.total / 30)} />
                )}
              </>
            )}
          </Stack>
          {editTicket && (
            <TicketEditorModal
              ticket={ticket}
              requestToken={data.requestToken}
              onClose={() => setEditTicket(false)}
              onSaved={() => {
                setEditTicket(false)
                ticketChanged(false)
              }}
            />
          )}
          {complete && (
            <TicketCompletionModal
              url={url}
              requestToken={data.requestToken}
              onClose={() => setComplete(false)}
              onSaved={() => {
                setComplete(false)
                ticketChanged(false)
              }}
            />
          )}
          {editFollowUp && (
            <DraggableModal
              opened
              title={t('serviceTickets.edit_follow_up')}
              onClose={() => setEditFollowUp(null)}
              closeOnClickOutside={!savingFollowUp}
              closeOnEscape={!savingFollowUp}
              withCloseButton={!savingFollowUp}
            >
              <TicketFollowUpForm
                item={editFollowUp}
                url={followUpUrl}
                requestToken={data.requestToken}
                onCancel={() => setEditFollowUp(null)}
                onSavingChange={setSavingFollowUp}
                onSaved={() => {
                  setEditFollowUp(null)
                  refreshFirstPage()
                }}
              />
            </DraggableModal>
          )}
        </>
      )}
    </Stack>
  )
}
