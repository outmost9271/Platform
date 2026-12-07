import { Alert, Badge, Button, Group, Pagination, Stack, Text, Title } from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import classes from '@Styles/RecordList.module.css'
import { TicketFollowUpForm } from './TicketFollowUpForm'
import { loadFollowUps, loadProblemLevels, loadTicketDetails, ticketsUrl } from './serviceTicketsApi'

export function TicketDetails({ id, onBack }: { id: string; onBack: () => void }) {
  const { t } = useTranslation()
  const url = `${ticketsUrl}/${id}`
  const { data, error, mutate } = useSWR(url, loadTicketDetails)
  const { data: levels } = useSWR(`${ticketsUrl}/options/problem-levels`, loadProblemLevels)
  const [page, setPage] = useState(1)
  const followUps = useSWR(data ? `${url}/follow-ups?page=${page}` : null, loadFollowUps, { keepPreviousData: false })
  const ticket = data?.ticket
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
      {ticket && (
        <>
          <Title order={2}>{ticket.customerName}</Title>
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
            <TicketFollowUpForm
              url={`${url}/follow-ups`}
              requestToken={data!.requestToken}
              onSaved={() => {
                if (page === 1) void followUps.mutate().catch(() => {})
                else setPage(1)
              }}
            />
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
                          <Text style={{ whiteSpace: 'pre-wrap' }}>{item.content}</Text>
                        </Stack>
                      </RecordListItem>
                    ))}
                  </RecordList>
                ) : (
                  <Text c="dimmed">{t('serviceTickets.no_follow_ups')}</Text>
                )}
                {followUps.data.total > 30 && (
                  <Pagination value={page} onChange={setPage} total={Math.ceil(followUps.data.total / 30)} />
                )}
              </>
            )}
          </Stack>
        </>
      )}
    </Stack>
  )
}
