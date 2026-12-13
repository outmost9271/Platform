import {
  Anchor,
  Badge,
  Button,
  Group,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core'
import { mdiFolderOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import useSWR from 'swr'
import { Empty } from '@Components/Empty'
import { AppSelect } from '@Components/ui/AppSelect'
import { ListFooter } from '@Components/ui/ListFooter'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { SearchInput } from '@Components/ui/SearchInput'
import { useListReturn } from '@Hooks/useListReturn'
import { usePagedSearch } from '@Hooks/usePagedSearch'
import adminTable from '@Styles/AdminListTable.module.css'
import classes from '@Styles/Projects.module.css'
import responsive from '@Styles/ResponsiveTable.module.css'
import { ProjectResultBadge } from './ProjectBadges'
import { ProjectRowsPending } from './ProjectsShell'
import {
  getStageName,
  isForbiddenError,
  isUnauthorizedError,
  loadProjectsData,
  type ProjectListResponse,
  type ProjectMetadata,
  projectsBaseUrl,
  projectsPageSize,
} from './projectApi'

export function ProjectsListView({ metadata }: { metadata: ProjectMetadata }) {
  const { t } = useTranslation()
  const { initial, detailLink, page, setPage, onPageLoaded } = useListReturn({
    scope: 'all' as 'all' | 'mine', search: '', stage: null as string | null, result: null as string | null,
  }, projectsPageSize)
  const [scope, setScope] = useState(initial.scope)
  const { input, setInput, query, pending } = usePagedSearch(initial.search, setPage)
  const [stage, setStage] = useState(initial.stage)
  const [result, setResult] = useState(initial.result)
  const origin = detailLink({ scope, search: query, stage, result })

  const params = new URLSearchParams({ page: String(page) })
  if (scope === 'mine') params.set('mine', 'true')
  if (query) params.set('search', query.slice(0, 200))
  if (stage) params.set('stage', stage)
  if (result) params.set('result', result)

  // A filter changed during debounce must not request page one of the previous search.
  const url = pending ? null : `${projectsBaseUrl}?${params.toString()}`
  const { data: response, error, isValidating, mutate } = useSWR(url, loadProjectsData<ProjectListResponse>, {
    keepPreviousData: false,
    dedupingInterval: 0,
    refreshInterval: 0,
    onSuccess: onPageLoaded,
  })
  const data = isUnauthorizedError(error) || isForbiddenError(error) ? undefined : response
  const correctingPage = data && page > Math.max(1, Math.ceil(data.total / projectsPageSize))

  const stageOptions = [
    ...metadata.stages.map((item) => ({
      value: String(item.number),
      label: `${item.number} ${item.name}`,
    })),
    { value: '6', label: `6 ${t('projects.stages.completed')}` },
  ]

  const resultOptions = [
    { value: 'open', label: t('projects.results.open') },
    { value: 'won', label: t('projects.results.won') },
    { value: 'lost', label: t('projects.results.lost') },
    { value: 'invalid', label: t('projects.results.invalid') },
  ]

  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
        <Stack gap={2}>
          <Title order={2}>{t('projects.list.title')}</Title>
          <Text size="sm" c="dimmed">
            {t('projects.list.subtitle')}
          </Text>
        </Stack>
        <Button component={Link} to="/projects/new" leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}>
          {t('projects.list.create')}
        </Button>
      </Group>

      <Group justify="space-between" align="center" gap="sm" wrap="wrap" className={classes.toolbar}>
        <SegmentedControl
          classNames={{ root: classes.toolbarSegments, label: classes.segmentLabel }}
          value={scope}
          onChange={(val) => {
            setScope(val as 'all' | 'mine')
            setPage(1)
          }}
          data={[
            { value: 'all', label: t('projects.list.scope_all') },
            { value: 'mine', label: t('projects.list.scope_mine') },
          ]}
        />

        <Group gap="xs" wrap="wrap" className={classes.toolbarFilters}>
          <SearchInput
            className={classes.searchInput}
            placeholder={t('projects.list.search_placeholder')}
            maxLength={200}
            value={input}
            onChange={(event) => setInput(event.currentTarget.value)}
          />

          <div className={classes.filterPair}>
            <AppSelect
              appearance="toolbar"
              clearable
              aria-label={t('projects.list.col_stage')}
              placeholder={t('projects.list.stage_all')}
              data={stageOptions}
              value={stage}
              onChange={(val) => {
                setStage(val)
                setPage(1)
              }}
            />
            <AppSelect
              appearance="toolbar"
              clearable
              aria-label={t('projects.list.col_result')}
              placeholder={t('projects.list.result_all')}
              data={resultOptions}
              value={result}
              onChange={(val) => {
                setResult(val)
                setPage(1)
              }}
            />
          </div>

          <RefreshButton
            label={t('projects.common.refresh')}
            disabled={pending}
            loading={isValidating && Boolean(data)}
            onClick={() => void mutate().catch(() => {})}
          />
        </Group>
      </Group>

      {error && (
        <RetryNotice
          loading={isValidating}
          onRetry={() => void mutate().catch(() => {})}
          retryLabel={t('projects.common.retry')}
        >
          {t('projects.common.load_error')}
        </RetryNotice>
      )}

      {!error && (!data || correctingPage) ? (
        <ProjectRowsPending />
      ) : data && !correctingPage ? (
        data.items.length > 0 ? (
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
                    <Table.Th>{t('projects.list.col_project')}</Table.Th>
                    <Table.Th>{t('projects.list.col_stage')}</Table.Th>
                    <Table.Th>{t('projects.list.col_result')}</Table.Th>
                    <Table.Th>{t('projects.list.col_expected')}</Table.Th>
                    <Table.Th>{t('projects.list.col_owner')}</Table.Th>
                    <Table.Th>{t('projects.list.col_source')}</Table.Th>
                    <Table.Th ta="right">{t('projects.list.col_actions')}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {data.items.map((item) => (
                    <Table.Tr key={item.id}>
                      <Table.Td>
                        <Stack gap={2} miw={0}>
                          <Anchor
                            component={Link}
                            to={`/projects/${item.id}`}
                            {...origin}
                            fw={600}
                            size="sm"
                            c="inherit"
                            className={responsive.primary}
                          >
                            {item.name}
                          </Anchor>
                          <Group gap={6} wrap="wrap">
                            <Text size="xs" c="dimmed">
                              {item.customerName}
                            </Text>
                            <Text size="xs" c="dimmed">
                              ·
                            </Text>
                            <Text component="span" size="xs" ff="monospace" c="dimmed">
                              {item.code}
                            </Text>
                          </Group>
                        </Stack>
                      </Table.Td>
                      <Table.Td data-label={t('projects.list.col_stage')}>
                        <Text size="sm" fw={500}>
                          {item.stage} · {getStageName(metadata.stages, item.stage, t('projects.stages.completed'))}
                        </Text>
                      </Table.Td>
                      <Table.Td data-label={t('projects.list.col_result')}>
                        <ProjectResultBadge result={item.result} />
                      </Table.Td>
                      <Table.Td data-label={t('projects.list.col_expected')}>
                        <Text size="sm" ff="monospace">
                          {item.expectedDate}
                        </Text>
                      </Table.Td>
                      <Table.Td data-label={t('projects.list.col_owner')}>
                        <Text size="sm">{item.ownerName}</Text>
                      </Table.Td>
                      <Table.Td data-label={t('projects.list.col_source')}>
                        <Badge variant="outline" color="gray">
                          {item.source}
                        </Badge>
                      </Table.Td>
                      <Table.Td ta="right" className={responsive.action}>
                        <Button component={Link} to={`/projects/${item.id}`} {...origin} size="xs" variant="subtle">
                          {t('projects.list.open_project')}
                        </Button>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </div>

            <ListFooter
              appearance="compact"
              total={data.total}
              page={page}
              pageSize={projectsPageSize}
              onPageChange={setPage}
            >
              {t('projects.list.total', { count: data.total })}
            </ListFooter>
          </Stack>
        ) : (
          <Empty appearance="panel" mdiPath={mdiFolderOutline} description={t('projects.list.empty')} />
        )
      ) : null}
    </Stack>
  )
}
