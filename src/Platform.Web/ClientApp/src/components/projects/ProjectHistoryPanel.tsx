import {
  Button,
  Group,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core'
import { mdiChevronDown, mdiChevronUp, mdiHistory } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Fragment, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty } from '@Components/Empty'
import { AppSelect } from '@Components/ui/AppSelect'
import { ListFooter } from '@Components/ui/ListFooter'
import { SearchInput } from '@Components/ui/SearchInput'
import adminTable from '@Styles/AdminListTable.module.css'
import classes from '@Styles/Projects.module.css'
import responsive from '@Styles/ResponsiveTable.module.css'
import { ActivityTypeBadge, QuoteStatusBadge } from './ProjectBadges'
import { HistoricalStageCard } from './StageWorkspacePanel'
import {
  formatDateTime,
  formatMoney,
  type ProjectDetail,
  type ProjectEvent,
  type ProjectMetadata,
  projectsPageSize,
} from './projectApi'

const eventTypes = ['create', 'basic', 'stage', 'advance', 'quote', 'submit', 'approval', 'complete'] as const

function findMatchingStageNumber(event: ProjectEvent, metadata: ProjectMetadata): number | null {
  if (event.type !== 'stage' && event.type !== 'advance') return null
  // For "A → B" advance descriptions, inspect the completed source stage A.
  const sourcePart = event.type === 'advance' ? event.description.split('→')[0] : event.description
  const found = metadata.stages.find((stage) => sourcePart.includes(stage.name))
  return found?.number ?? null
}

function findMatchingQuoteRevision(event: ProjectEvent): number | null {
  if (!['quote', 'submit', 'approval'].includes(event.type)) return null
  const match = /R(\d+)/.exec(event.description)
  return match ? Number(match[1]) : null
}

export function ProjectHistoryPanel({
  project,
  metadata,
  onInspectQuoteRevision,
}: {
  project: ProjectDetail
  metadata: ProjectMetadata
  onInspectQuoteRevision: (revision: number) => void
}) {
  const { t } = useTranslation()
  const [typeFilter, setTypeFilter] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  const orderedEvents = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    return project.content.events
      .map((event, index) => ({ event, key: `${event.time}-${index}` }))
      .reverse()
      .filter(({ event }) => {
        if (typeFilter && event.type !== typeFilter) return false
        if (!keyword) return true
        return (
          event.description.toLowerCase().includes(keyword) ||
          event.userName.toLowerCase().includes(keyword)
        )
      })
  }, [project.content.events, typeFilter, search])

  const pagedEvents = orderedEvents.slice((page - 1) * projectsPageSize, page * projectsPageSize)

  const typeOptions = eventTypes.map((type) => ({
    value: type,
    label: t(`projects.detail.history.types.${type}`),
  }))

  return (
    <Stack gap="md">
      <Group justify="space-between" align="center" wrap="wrap" gap="sm">
        <Title order={4}>{t('projects.detail.history.title')}</Title>
        <Group gap="xs" wrap="wrap">
          <AppSelect
            appearance="toolbar"
            w={160}
            clearable
            aria-label={t('projects.detail.history.col_type')}
            placeholder={t('projects.detail.history.type_all')}
            data={typeOptions}
            value={typeFilter}
            onChange={(val) => {
              setTypeFilter(val)
              setPage(1)
            }}
          />
          <SearchInput
            className={classes.searchInput}
            placeholder={t('projects.detail.history.search_placeholder')}
            value={search}
            onChange={(event) => {
              setSearch(event.currentTarget.value)
              setPage(1)
            }}
          />
        </Group>
      </Group>

      {pagedEvents.length > 0 ? (
        <Stack gap="sm">
          <div className={responsive.wide}>
            <Table
              className={adminTable.table}
              verticalSpacing="sm"
              horizontalSpacing="md"
              withTableBorder={false}
              withColumnBorders={false}
              withRowBorders={false}
              striped
              highlightOnHover
            >
              <Table.Thead>
                <Table.Tr>
                  <Table.Th w={160}>{t('projects.detail.history.col_time')}</Table.Th>
                  <Table.Th w={130}>{t('projects.detail.history.col_operator')}</Table.Th>
                  <Table.Th w={120}>{t('projects.detail.history.col_type')}</Table.Th>
                  <Table.Th>{t('projects.detail.history.col_content')}</Table.Th>
                  <Table.Th w={100} ta="right">
                    {t('projects.detail.history.col_detail')}
                  </Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {pagedEvents.map(({ event, key }) => {
                  const stageNum = findMatchingStageNumber(event, metadata)
                  const quoteRev = findMatchingQuoteRevision(event)
                  const quoteMatch = quoteRev
                    ? project.content.quotes.find((item) => item.revision === quoteRev)
                    : undefined
                  const expandable = Boolean(
                    stageNum || quoteMatch || event.type === 'create' || event.type === 'complete'
                  )
                  const expanded = expandedKey === key

                  return (
                    <Fragment key={key}>
                      <Table.Tr>
                        <Table.Td>
                          <Text size="xs" ff="monospace" c="dimmed">
                            {formatDateTime(event.time)}
                          </Text>
                        </Table.Td>
                        <Table.Td data-label={t('projects.detail.history.col_operator')}>
                          <Text size="sm" fw={500}>
                            {event.userName}
                          </Text>
                        </Table.Td>
                        <Table.Td data-label={t('projects.detail.history.col_type')}>
                          <ActivityTypeBadge type={event.type} />
                        </Table.Td>
                        <Table.Td className={responsive.full}>
                          <Text size="sm" className={classes.preserveLines}>
                            {event.description}
                          </Text>
                        </Table.Td>
                        <Table.Td ta="right" className={responsive.action}>
                          {expandable ? (
                            <Button
                              type="button"
                              size="xs"
                              variant="subtle"
                              rightSection={
                                <Icon path={expanded ? mdiChevronUp : mdiChevronDown} size={0.7} aria-hidden="true" />
                              }
                              onClick={() => setExpandedKey(expanded ? null : key)}
                            >
                              {t(expanded ? 'projects.detail.history.collapse' : 'projects.detail.history.expand')}
                            </Button>
                          ) : (
                            <Text size="xs" c="dimmed">
                              —
                            </Text>
                          )}
                        </Table.Td>
                      </Table.Tr>

                      {expanded && (
                        <Table.Tr className={classes.expandedRow}>
                          <Table.Td colSpan={5}>
                            {stageNum && (
                              <HistoricalStageCard
                                project={project}
                                stageDef={
                                  metadata.stages.find((item) => item.number === stageNum) ?? metadata.stages[0]
                                }
                              />
                            )}
                            {!stageNum && quoteMatch && (
                              <Group justify="space-between" align="center" wrap="wrap" gap="sm" className={classes.panel}>
                                <Group gap="md" wrap="wrap">
                                  <Text size="sm" fw={600}>
                                    {t('projects.detail.quote.revision_label', { rev: quoteMatch.revision })}
                                  </Text>
                                  <QuoteStatusBadge status={quoteMatch.status} />
                                  <Text size="sm" fw={600}>
                                    {formatMoney(quoteMatch.total)}
                                  </Text>
                                  {quoteMatch.customerName && (
                                    <Text size="xs" c="dimmed">
                                      {t('projects.detail.quote.snapshot_customer')}：{quoteMatch.customerName}
                                    </Text>
                                  )}
                                </Group>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="default"
                                  onClick={() => onInspectQuoteRevision(quoteMatch.revision)}
                                >
                                  {t('projects.common.view_details')}
                                </Button>
                              </Group>
                            )}
                            {event.type === 'create' && (
                              <dl className={classes.kvList}>
                                <dt>{t('projects.detail.basic.source_type')}</dt>
                                <dd>
                                  {project.leadCode
                                    ? `${t('projects.source.lead')}（${project.leadCode}）`
                                    : t('projects.source.sales')}
                                </dd>
                                <dt>{t('projects.create.requirement')}</dt>
                                <dd className={classes.preserveLines}>{project.content.requirement}</dd>
                                <dt>{t('projects.create.budget')}</dt>
                                <dd className={classes.preserveLines}>{project.content.budget}</dd>
                              </dl>
                            )}
                            {event.type === 'complete' && (
                              <dl className={classes.kvList}>
                                <dt>{t('projects.detail.completed.date')}</dt>
                                <dd>{project.completedDate ?? '—'}</dd>
                                <dt>{t('projects.detail.completed.note')}</dt>
                                <dd className={classes.preserveLines}>{project.content.completionNote}</dd>
                              </dl>
                            )}
                          </Table.Td>
                        </Table.Tr>
                      )}
                    </Fragment>
                  )
                })}
              </Table.Tbody>
            </Table>
          </div>

          <ListFooter
            appearance="compact"
            total={orderedEvents.length}
            page={page}
            pageSize={projectsPageSize}
            onPageChange={setPage}
          >
            {t('projects.detail.history.total', { count: orderedEvents.length })}
          </ListFooter>
        </Stack>
      ) : (
        <Empty appearance="panel" mdiPath={mdiHistory} description={t('projects.detail.history.empty')} />
      )}
    </Stack>
  )
}
