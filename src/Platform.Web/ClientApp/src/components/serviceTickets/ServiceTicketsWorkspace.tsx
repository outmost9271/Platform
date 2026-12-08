import { Alert, Anchor, Badge, Button, Group, Stack, Text, Title } from '@mantine/core'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { Empty } from '@Components/Empty'
import { ListFooter } from '@Components/ui/ListFooter'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import classes from '@Styles/RecordList.module.css'
import { TicketDetails } from './TicketDetails'
import { TicketEditorModal } from './TicketEditorModal'
import { loadProblemLevels, loadTickets, ticketsUrl } from './serviceTicketsApi'

export function ServiceTicketsWorkspace() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('ticket')
  const [page, setPage] = useState(1)
  const [opened, setOpened] = useState(false)
  const { data, error, isLoading, mutate } = useSWR(selectedId ? null : `${ticketsUrl}?page=${page}`, loadTickets, {
    keepPreviousData: false,
  })
  const { data: levels } = useSWR(data ? `${ticketsUrl}/options/problem-levels` : null, loadProblemLevels)
  const select = (id?: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (id) next.set('ticket', id)
      else next.delete('ticket')
      return next
    })
  const { mutate: invalidate } = useSWRConfig()
  if (selectedId) {
    return (
      <TicketDetails
        key={selectedId}
        id={selectedId}
        onBack={() => select()}
        onChanged={(removed) => {
          void invalidate((key) => typeof key === 'string' && key.startsWith(`${ticketsUrl}?page=`), undefined, {
            revalidate: false,
          })
          if (removed) {
            setPage(1)
            select()
          }
        }}
      />
    )
  }
  const loginRequired = axios.isAxiosError(error) && error.response?.status === 401
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>{t('common.tab.service_tickets')}</Title>
        <Group gap="sm">
          <Button component={Link} to="/product-lines" variant="subtle">
            {t('productLines.title')}
          </Button>
          {data && !error && (
            <Button leftSection={<Icon path={mdiPlus} size={0.8} />} onClick={() => setOpened(true)}>
              {t('serviceTickets.add')}
            </Button>
          )}
        </Group>
      </Group>
      {isLoading && !data && (
        <Text c="dimmed" role="status">
          {t('customers.loading')}
        </Text>
      )}
      {error && (
        <Alert color={loginRequired ? 'gray' : 'red'}>
          {loginRequired ? (
            <Anchor
              component={Link}
              to={`/account/login?from=${encodeURIComponent('/reports?section=service-tickets')}`}
            >
              {t('serviceTickets.login')}
            </Anchor>
          ) : (
            <Stack gap="xs">
              <Text>{t('serviceTickets.load_error')}</Text>
              <Button variant="default" onClick={() => void mutate().catch(() => {})}>
                {t('customers.retry')}
              </Button>
            </Stack>
          )}
        </Alert>
      )}
      {data && !loginRequired && (
        <>
          {data.items.length ? (
            <RecordList aria-label={t('common.tab.service_tickets')}>
              {data.items.map((ticket) => (
                <RecordListItem key={ticket.id}>
                  <Stack gap={4} className={classes.name}>
                    <Anchor component="button" ta="left" fw={600} c="inherit" onClick={() => select(ticket.id)}>
                      {ticket.customerName}
                    </Anchor>
                    <Group gap="xs">
                      <Text size="sm">
                        {t('serviceTickets.fault')} · {ticket.faultHandling.productLineName}
                      </Text>
                      {ticket.completedAt && (
                        <Badge color="teal" variant="light">
                          {t('serviceTickets.completed')}
                        </Badge>
                      )}
                      {ticket.withdrawnAt && (
                        <Badge color="gray" variant="light">
                          {t('serviceTickets.withdrawn')}
                        </Badge>
                      )}
                    </Group>
                    <Text size="sm" c="dimmed">
                      {levels?.find((level) => level.value === ticket.faultHandling.problemLevel)?.label ??
                        ticket.faultHandling.problemLevel}
                    </Text>
                    <Text size="sm" c="dimmed">
                      {ticket.startDate}
                    </Text>
                  </Stack>
                  <Button variant="subtle" onClick={() => select(ticket.id)} className={classes.actions}>
                    {t('serviceTickets.follow')}
                  </Button>
                </RecordListItem>
              ))}
            </RecordList>
          ) : (
            <Empty />
          )}
          <ListFooter total={data.total} page={page} onPageChange={setPage}>
            {t('serviceTickets.total', { count: data.total })}
          </ListFooter>
        </>
      )}
      {opened && data && (
        <TicketEditorModal
          requestToken={data.requestToken}
          onClose={() => setOpened(false)}
          onSaved={(ticket) => {
            setOpened(false)
            select(ticket.id)
            void mutate().catch(() => {})
          }}
        />
      )}
    </Stack>
  )
}
