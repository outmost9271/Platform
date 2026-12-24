import { Button, Group, Progress, SimpleGrid, Table, Text, Title, UnstyledButton } from '@mantine/core'
import { mdiChevronRight } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { projectResultColors, useStageText } from '@Features/projects/public/customerRecords'
import { TicketPriority } from '@Features/serviceTickets/public/customerRecords'
import { DistributionRing } from '@Shared/ui/MetricDisplay'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { formatMoney } from '@Shared/utils/currency'
import { closedProjectStage } from '../model/customerDrill'
import { followUpSummary } from '../model/customerFollowUps'
import {
  daysBetween, rate, recentRange, winRate, type CustomerOverviewData, type OpenMetric,
  type OverviewProjects, type OverviewTickets, type Range,
} from '../model/customerOverview'
import styles from './CustomerOverview.module.css'

const ticketColors = { completed: 'var(--app-measure)', active: 'var(--app-measure-muted)' }
const percent = (value: number, total: number) => total ? (100 * value) / total : 0

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className={styles.section}>
      <Group justify="space-between" gap="sm" mih={28}>
        <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
        {aside}
      </Group>
      {children}
    </section>
  )
}

function DetailLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <Button type="button" variant="light" size="compact-sm" w="fit-content" onClick={onClick}
    rightSection={<Icon path={mdiChevronRight} size={0.75} aria-hidden />}>
    <span>{children}</span>
  </Button>
}

function Projects({ data, open }: { data: OverviewProjects; open: OpenMetric }) {
  const { t } = useTranslation()
  const stageText = useStageText()
  return (
    <Section title={t('customers.overview.projects')} aside={
      <Text size="sm">{t('customers.overview.winRate')} <strong>{winRate(data)}</strong></Text>
    }>
      <div className={styles.distribution}>
        <DistributionRing label={t('customers.overview.labels.projects')} value={String(data.total)}
          sections={data.results.map(({ result, count }) => ({ color: projectResultColors[result], value: percent(count, data.total) }))} />
        <div>
          {data.results.map(({ result, count, amount }) => (
            <UnstyledButton type="button" key={result} className={styles.result}
              onClick={() => open({ tab: 'projects', filters: { result } })}>
              <span className={styles.legend}><i style={{ backgroundColor: projectResultColors[result] }} />
                {t(`customers.related.${result}`)}</span>
              <strong>{count}</strong><span>{formatMoney(amount)}</span>
            </UnstyledButton>
          ))}
        </div>
      </div>
      <div>
        <Title order={3} size="sm" mb="xs">{t('customers.overview.stages')}</Title>
        {data.stages.map(({ stage, name, count }) => {
          const label = stage === closedProjectStage ? t('customers.related.closed') : stageText(name)
          return <UnstyledButton type="button" className={styles.stage} key={stage}
            onClick={() => open({ tab: 'projects', filters: { stage: String(stage) } })}>
            <span>{label}</span>
            <Progress value={percent(count, data.total)} color="var(--app-measure)" size={6} aria-hidden />
            <strong>{count}</strong>
          </UnstyledButton>
        })}
      </div>
    </Section>
  )
}

function Tickets({ data, recent, open }: { data: OverviewTickets; recent?: Range; open: OpenMetric }) {
  const { t } = useTranslation()
  const highest = data.levels.find(({ active, completed }) => active + completed > 0)?.priority
  const recentText = <>{t('customers.overview.recent')} <strong>{data.recent}</strong></>
  return (
    <Section title={t('customers.overview.tickets')} aside={recent
      ? <DetailLink onClick={() => open({ tab: 'tickets', range: recent })}>{recentText}</DetailLink>
      : <Text size="sm" c="dimmed">{recentText}</Text>}>
      <div className={styles.distribution}>
        <DistributionRing label={t('customers.overview.closeRate')} value={rate(data.completed, data.total)}
          sections={[
            { color: ticketColors.completed, value: percent(data.completed, data.total) },
            { color: ticketColors.active, value: percent(data.active, data.total) },
          ]} />
        <div className={styles.ticketFacts}>
          {(['completed', 'active'] as const).map((status) => (
            <UnstyledButton key={status} type="button" onClick={() => open({ tab: 'tickets', filters: { status } })}>
              <span className={styles.legend}><i style={{ backgroundColor: ticketColors[status] }} />{t(`customers.overview.${status}`)}</span>
              <strong>{data[status]}</strong>
            </UnstyledButton>
          ))}
          <div><span>{t('customers.overview.longest')}</span>
            <strong>{data.longestOpenDays == null ? '—' : t('customers.overview.days', { count: data.longestOpenDays })}</strong>
          </div>
          <div><span>{t('customers.overview.highest')}</span><strong>{highest ?? '—'}</strong></div>
        </div>
      </div>
      <BusinessTable variant="metrics" aria-label={t('serviceTickets.problem_level')} className={styles.levels}
        verticalSpacing={4} horizontalSpacing="xs">
        <Table.Thead><Table.Tr>
          <Table.Th scope="col">{t('serviceTickets.problem_level')}</Table.Th>
          <Table.Th scope="col" ta="right">{t('customers.overview.total')}</Table.Th>
          <Table.Th scope="col" ta="right">{t('customers.overview.completed')}</Table.Th>
          <Table.Th scope="col" ta="right">{t('customers.overview.active')}</Table.Th>
        </Table.Tr></Table.Thead>
        <Table.Tbody>
          {data.levels.map(({ priority, active, completed }) => {
            const go = (status?: string) => open({ tab: 'tickets', filters: status ? { priority, status } : { priority } })
            const total = active + completed
            return <Table.Tr key={priority}>
              <Table.Th scope="row">
                <Group wrap="nowrap" gap="sm">
                  <TicketPriority priority={priority} />
                  <Progress.Root flex={1} size={7} aria-hidden>
                    <Progress.Section color={ticketColors.completed} value={percent(completed, data.total)} />
                    <Progress.Section color={ticketColors.active} value={percent(active, data.total)} />
                  </Progress.Root>
                </Group>
              </Table.Th>
              {([['total', total], ['completed', completed], ['active', active]] as const).map(([status, count]) => (
                <Table.Td key={status} ta="right">
                  <UnstyledButton type="button" aria-label={`${priority} · ${t(`customers.overview.${status}`)} ${count}`}
                    onClick={() => go(status === 'total' ? undefined : status)}>{count}</UnstyledButton>
                </Table.Td>
              ))}
            </Table.Tr>
          })}
        </Table.Tbody>
      </BusinessTable>
    </Section>
  )
}

function Contacts({ data, open }: { data: CustomerOverviewData['contacts']; open: OpenMetric }) {
  const { t } = useTranslation()
  const states = ['employed', 'notEmployed', 'unknown'] as const
  const colors = { employed: 'var(--app-measure)', notEmployed: 'var(--mantine-color-dimmed)', unknown: 'var(--app-measure-muted)' }
  return (
    <Section title={t('customers.overview.contacts')}>
      <Progress.Root size={10} aria-hidden>
        {states.map((key) => <Progress.Section key={key} color={colors[key]} value={percent(data[key], data.total)} />)}
      </Progress.Root>
      <SimpleGrid cols={3} spacing="xs">
        {states.map((key) => (
          <UnstyledButton type="button" key={key} className={styles.contact}
            onClick={() => open({ tab: 'contacts', filters: { employment: key } })}>
            <span className={styles.legend}><i style={{ backgroundColor: colors[key] }} />
              {t(`customers.overview.${key}`)}</span>
            <strong>{data[key]}</strong>
          </UnstyledButton>
        ))}
      </SimpleGrid>
      <DetailLink onClick={() => open({ tab: 'contacts', filters: { employment: 'complete' } })}>
        {t('customers.overview.complete')} <strong>{data.complete} / {data.total}</strong> · {rate(data.complete, data.total)}
      </DetailLink>
    </Section>
  )
}

function FollowUps({ data, today, month, open, channelsAllowed }: {
  data: CustomerOverviewData['followUps']; today: string; month?: Range; open: OpenMetric; channelsAllowed: boolean
}) {
  const { t } = useTranslation()
  const latest = data.latest[0]
  const since = latest && daysBetween(latest.date, today)
  const monthly = <>{t('customers.overview.thisMonth')} <strong>{data.thisMonth}</strong></>
  return (
    <Section title={t('customers.overview.followUps')} aside={month
      ? <DetailLink onClick={() => open({ tab: 'follow-ups', range: month })}>{monthly}</DetailLink>
      : <Text size="sm" c="dimmed">{monthly}</Text>}>
      {!latest ? <Empty appearance="compact" title={t('customerModules.follow_up.empty')} /> : <div>
        <Group gap="xs" mb={6}>
          <Text size="sm" c="dimmed">{t('customers.overview.last')}</Text>
          <Text size="sm" fw={600}>{latest.date}</Text>
          {since >= 0 && <Text size="sm" c="dimmed">{t('customers.overview.since', { count: since })}</Text>}
        </Group>
        {data.latest.map((entry) => {
          const { type, related } = followUpSummary(entry, t, channelsAllowed)
          return (
            <UnstyledButton type="button" key={entry.id} className={styles.activity} onClick={() => open({ tab: 'follow-ups' })}>
              <span className={styles.byline}>{[entry.date, entry.authorName, type, related].filter(Boolean).join(' · ')}</span>
              <span>{entry.content}</span>
              {entry.nextPlan && <span className={styles.plan}>{t('customerModules.follow_up.next_plan')} · {entry.nextPlan}</span>}
            </UnstyledButton>
          )
        })}
      </div>}
    </Section>
  )
}

export function OverviewBreakdowns({ data, range, open, channelsAllowed }: {
  data: CustomerOverviewData; range?: Range; open: OpenMetric; channelsAllowed: boolean
}) {
  return (
    <div className={styles.analysis}>
      {data.projects && <Projects data={data.projects} open={open} />}
      <Tickets data={data.tickets} recent={recentRange(data.today, '30days', range)} open={open} />
      <Contacts data={data.contacts} open={open} />
      <FollowUps data={data.followUps} today={data.today} month={recentRange(data.today, 'month', range)} open={open} channelsAllowed={channelsAllowed} />
    </div>
  )
}
