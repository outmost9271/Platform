import { Badge, Group, Progress, RingProgress, SimpleGrid, Stack, Table, Text, Title, UnstyledButton } from '@mantine/core'
import { mdiChevronRight } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useStageText } from '@Features/projects/public/customerRecords'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { formatMoney } from '@Shared/utils/currency'
import { followUpSummary } from '../model/customerFollowUps'
import {
  daysBetween, rate, recentRange, winRate, type CustomerOverviewData, type OpenMetric,
  type OverviewProjects, type OverviewTickets, type Range,
} from '../model/customerOverview'
import customerStyles from '../CustomerWorkspace.module.css'
import styles from './CustomerOverview.module.css'

const resultColors = { open: 'blue.6', won: 'teal.6', lost: 'orange.6', invalid: 'gray.3' }
const priorityColors: Record<string, string> = { P1: 'red', P2: 'orange', P3: 'blue', P4: 'gray' }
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
  return <UnstyledButton type="button" className={styles.link} onClick={onClick}>
    {children}<Icon path={mdiChevronRight} size={0.75} aria-hidden />
  </UnstyledButton>
}

function Ring({ label, value, sections }: { label: string; value: string; sections: { color: string; value: number }[] }) {
  return <RingProgress size={146} thickness={13} rootColor="var(--overview-track)"
    sections={sections.filter((item) => item.value > 0)}
    label={<Stack align="center" gap={0}>
      <Text fw={650} fz={21} lh={1.35}>{value}</Text>
      <Text c="dimmed" size="xs">{label}</Text>
    </Stack>} />
}

function Projects({ data, open }: { data: OverviewProjects; open: OpenMetric }) {
  const { t } = useTranslation()
  const stageText = useStageText()
  return (
    <Section title={t('customers.overview.projects')} aside={
      <Group gap="lg">
        <Text size="sm">{t('customers.overview.winRate')} <strong>{winRate(data)}</strong></Text>
        <DetailLink onClick={() => open({ tab: 'projects', filters: { overdue: 'true' } })}>
          {t('customers.overview.overdue')} <strong className={data.overdue ? styles.warning : undefined}>{data.overdue}</strong>
        </DetailLink>
      </Group>
    }>
      <div className={styles.distribution}>
        <Ring label={t('customers.overview.labels.projects')} value={String(data.total)}
          sections={data.results.map(({ result, count }) => ({ color: resultColors[result], value: percent(count, data.total) }))} />
        <div>
          {data.results.map(({ result, count, amount }) => (
            <UnstyledButton type="button" key={result} className={styles.result}
              onClick={() => open({ tab: 'projects', filters: { result } })}>
              <span><i style={{ backgroundColor: `var(--mantine-color-${resultColors[result].replace('.', '-')})` }} />
                {t(`customers.related.${result}`)}</span>
              <strong>{count}</strong><span>{formatMoney(amount)}</span>
            </UnstyledButton>
          ))}
        </div>
      </div>
      <div>
        <Title order={3} size="sm" mb="xs">{t('customers.overview.stages')}</Title>
        {data.stages.map(({ stage, name, count }) => {
          const label = stage === 6 ? t('customers.related.closed') : stageText(name)
          return <UnstyledButton type="button" className={styles.stage} key={stage}
            onClick={() => open({ tab: 'projects', filters: { stage: String(stage) } })}>
            <span>{label}</span>
            <Progress value={percent(count, data.total)} color={stage === 6 ? resultColors.won : resultColors.open}
              size={7} aria-hidden />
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
        <Ring label={t('customers.overview.closeRate')} value={rate(data.completed, data.total)}
          sections={[
            { color: resultColors.won, value: percent(data.completed, data.total) },
            { color: resultColors.open, value: percent(data.active, data.total) },
          ]} />
        <div className={styles.ticketFacts}>
          {(['completed', 'active'] as const).map((status) => (
            <UnstyledButton key={status} type="button" onClick={() => open({ tab: 'tickets', filters: { status } })}>
              <span><i className={status === 'active' ? styles.active : styles.closed} />{t(`customers.overview.${status}`)}</span>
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
                  <Badge size="md" radius="sm" variant="outline" color={priorityColors[priority]}
                    className={customerStyles.statusBadge}>{priority}</Badge>
                  <Progress.Root flex={1} size={7} aria-hidden>
                    <Progress.Section color={resultColors.won} value={percent(completed, data.total)} />
                    <Progress.Section color={resultColors.open} value={percent(active, data.total)} />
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
  const colors = { employed: 'teal.6', notEmployed: 'orange.6', unknown: 'gray.3' }
  return (
    <Section title={t('customers.overview.contacts')}>
      <Progress.Root size={10} aria-hidden>
        {states.map((key) => <Progress.Section key={key} color={colors[key]} value={percent(data[key], data.total)} />)}
      </Progress.Root>
      <SimpleGrid cols={3} spacing="xs">
        {states.map((key) => (
          <UnstyledButton type="button" key={key} className={styles.contact}
            onClick={() => open({ tab: 'contacts', filters: { employment: key } })}>
            <span><i style={{ backgroundColor: `var(--mantine-color-${colors[key].replace('.', '-')})` }} />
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

function FollowUps({ data, today, month, open }: {
  data: CustomerOverviewData['followUps']; today: string; month?: Range; open: OpenMetric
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
          const { type, related } = followUpSummary(entry, t)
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

export function OverviewBreakdowns({ data, range, open }: { data: CustomerOverviewData; range?: Range; open: OpenMetric }) {
  return (
    <div className={styles.analysis}>
      {data.projects && <Projects data={data.projects} open={open} />}
      <Tickets data={data.tickets} recent={recentRange(data.today, '30days', range)} open={open} />
      <Contacts data={data.contacts} open={open} />
      <FollowUps data={data.followUps} today={data.today} month={recentRange(data.today, 'month', range)} open={open} />
    </div>
  )
}
