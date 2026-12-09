import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  ScrollArea,
  SegmentedControl,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { mdiFolderOutline, mdiMagnify, mdiPlus, mdiRefresh } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import useSWR from 'swr'
import { Empty } from '@Components/Empty'
import { AppSelect } from '@Components/ui/AppSelect'
import { ListFooter } from '@Components/ui/ListFooter'
import adminTable from '@Styles/AdminListTable.module.css'
import controls from '@Styles/OrganizationControls.module.css'
import classes from '@Styles/Projects.module.css'
import { ProjectResultBadge } from './ProjectBadges'
import {
  getStageName,
  loadProjectsData,
  type ProjectListResponse,
  type ProjectMetadata,
  projectsBaseUrl,
  projectsPageSize,
} from './projectApi'

export function ProjectsListView({ metadata }: { metadata: ProjectMetadata }) {
  const { t } = useTranslation()
  const [scope, setScope] = useState<'all' | 'mine'>('all')
  const [search, setSearch] = useState('')
  const [debouncedSearch] = useDebouncedValue(search, 300)
  const [stage, setStage] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [page, setPage] = useState(1)

  const params = new URLSearchParams({ page: String(page) })
  if (scope === 'mine') params.set('mine', 'true')
  if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim().slice(0, 200))
  if (stage) params.set('stage', stage)
  if (result) params.set('result', result)

  const url = `${projectsBaseUrl}?${params.toString()}`
  const { data, error, isLoading, isValidating, mutate } = useSWR(url, loadProjectsData<ProjectListResponse>, {
    keepPreviousData: true,
    refreshInterval: 0,
  })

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
        <Button component={Link} to="/projects/new" leftSection={<Icon path={mdiPlus} size={0.85} />}>
          {t('projects.list.create')}
        </Button>
      </Group>

      <Group justify="space-between" align="center" gap="sm" wrap="wrap" className={classes.toolbar}>
        <SegmentedControl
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
          <TextInput
            className={classes.searchInput}
            classNames={{ input: controls.input, section: controls.section }}
            aria-label={t('projects.list.search_placeholder')}
            placeholder={t('projects.list.search_placeholder')}
            maxLength={200}
            leftSection={<Icon path={mdiMagnify} size={0.8} />}
            value={search}
            onChange={(event) => {
              setSearch(event.currentTarget.value)
              setPage(1)
            }}
          />

          <AppSelect
            appearance="toolbar"
            w={160}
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
            w={140}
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

          <Tooltip label={t('projects.common.refresh')}>
            <ActionIcon
              className={controls.refresh}
              aria-label={t('projects.common.refresh')}
              loading={isValidating && Boolean(data)}
              onClick={() => void mutate().catch(() => {})}
            >
              <Icon path={mdiRefresh} size={0.85} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>

      {error && (
        <Alert color="red" role="alert">
          <Group justify="space-between" align="center" wrap="wrap">
            <Text size="sm">{t('projects.common.load_error')}</Text>
            <Button type="button" size="xs" variant="default" onClick={() => void mutate().catch(() => {})}>
              {t('projects.common.retry')}
            </Button>
          </Group>
        </Alert>
      )}

      {isLoading && !data ? (
        <Stack gap="xs" aria-busy="true" role="status">
          <Skeleton height={44} />
          <Skeleton height={44} />
          <Skeleton height={44} />
        </Stack>
      ) : data ? (
        data.items.length > 0 ? (
          <Stack gap="sm">
            <ScrollArea scrollbarSize={5} offsetScrollbars="present">
              <Table
                className={adminTable.table}
                miw={780}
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
                            fw={600}
                            size="sm"
                            c="inherit"
                            className={classes.projectLink}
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
                      <Table.Td>
                        <Text size="sm" fw={500}>
                          {item.stage} · {getStageName(metadata.stages, item.stage, t('projects.stages.completed'))}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <ProjectResultBadge result={item.result} />
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" ff="monospace">
                          {item.expectedDate}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{item.ownerName}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Badge variant="outline" color="gray" size="sm">
                          {item.source}
                        </Badge>
                      </Table.Td>
                      <Table.Td ta="right">
                        <Button component={Link} to={`/projects/${item.id}`} size="xs" variant="subtle">
                          {t('projects.list.open_project')}
                        </Button>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </ScrollArea>

            <ListFooter total={data.total} page={page} pageSize={projectsPageSize} onPageChange={setPage}>
              {t('projects.list.total', { count: data.total })}
            </ListFooter>
          </Stack>
        ) : (
          <Empty mdiPath={mdiFolderOutline} description={t('projects.list.empty')} />
        )
      ) : null}
    </Stack>
  )
}
