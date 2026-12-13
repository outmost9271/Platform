import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Breadcrumbs,
  Button,
  Divider,
  Group,
  Skeleton,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import {
  mdiAccountMultiplePlusOutline,
  mdiClose,
  mdiInformationOutline,
  mdiPlus,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router'
import useSWR, { type SWRResponse } from 'swr'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { AppSelect, type AppSelectProps } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { ListFooter } from '@Components/ui/ListFooter'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { SearchInput } from '@Components/ui/SearchInput'
import { useExitSnapshot } from '@Hooks/useExitSnapshot'
import { usePagedSearch } from '@Hooks/usePagedSearch'
import adminTable from '@Styles/AdminListTable.module.css'
import classes from '@Styles/Projects.module.css'
import responsive from '@Styles/ResponsiveTable.module.css'
import { CustomerSearchSelect } from './CustomerSearchSelect'
import { ProjectCodeBadge } from './ProjectBadges'
import { ProjectRowsPending } from './ProjectsShell'
import {
  type BasicInput,
  blankBasicInput,
  getApiErrorMessage,
  isForbiddenError,
  isUnauthorizedError,
  loadProjectsData,
  type PagedResponse,
  type ProjectMetadata,
  projectsBaseUrl,
  projectsPageSize,
  type SalesLead,
  writeProjects,
} from './projectApi'

const fieldOrder: AppSelectProps['inputWrapperOrder'] = ['label', 'input', 'description', 'error']

export function LeadsWorkspaceView({ metadata }: { metadata: ProjectMetadata }) {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const [page, setPage] = useState(1)
  const { input, setInput, query, pending } = usePagedSearch('', setPage)
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null)
  const selectedView = useRef<HTMLButtonElement>(null)
  const detailHeading = useRef<HTMLHeadingElement>(null)
  const returnButton = useRef<HTMLButtonElement>(null)
  const [createOpened, setCreateOpened] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  const { display: showSaving, onExitTransitionEnd } = useExitSnapshot(createOpened, creating)

  const convertLeadId = searchParams.get('convert')

  const params = new URLSearchParams({ page: String(page) })
  if (query) params.set('search', query.slice(0, 200))
  const url = pending ? null : `${projectsBaseUrl}/leads?${params.toString()}`

  const list = useSWR(url, loadProjectsData<PagedResponse<SalesLead>>, {
    keepPreviousData: false,
    dedupingInterval: 0,
    refreshInterval: 0,
    onSuccess: ({ total }) => {
      const last = Math.max(1, Math.ceil(total / projectsPageSize))
      if (page > last) setPage(last)
    },
  })
  const { error, isValidating, mutate } = list
  const data = isUnauthorizedError(error) || isForbiddenError(error) ? undefined : list.data
  const correctingPage = data && page > Math.max(1, Math.ceil(data.total / projectsPageSize))

  const requiredMsg = t('projects.common.required')
  const createForm = useForm<BasicInput>({
    initialValues: blankBasicInput(metadata.userId),
    validate: {
      name: (val) =>
        !val.trim()
          ? requiredMsg
          : val.trim().length > 200
            ? t('projects.common.max_length', { max: 200 })
            : null,
      customerId: (val) => (val ? null : requiredMsg),
      ownerId: (val) => (val ? null : requiredMsg),
      requirement: (val) =>
        !val.trim()
          ? requiredMsg
          : val.trim().length > 4000
            ? t('projects.common.max_length', { max: 4000 })
            : null,
      expectedDate: (val) => (val ? null : requiredMsg),
      budget: (val) =>
        !val.trim()
          ? requiredMsg
          : val.trim().length > 2000
            ? t('projects.common.max_length', { max: 2000 })
            : null,
    },
  })

  const ownerOptions = metadata.users.map((user) => ({ value: user.id, label: user.name }))

  const openConvert = (leadId: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.set('convert', leadId)
      return next
    })
  }

  const closeConvert = () => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('convert')
      return next
    })
  }

  if (convertLeadId) {
    return (
      <LeadConversion
        key={convertLeadId}
        leadId={convertLeadId}
        list={list}
        firstPage={page === 1 && !query}
        metadata={metadata}
        onCancel={closeConvert}
      />
    )
  }

  const selectedLead = selectedLeadId === null
    ? data?.items[0]
    : data?.items.find((item) => item.id === selectedLeadId)

  const showLead = (id: string) => {
    setSelectedLeadId(id)
    // Wait for a closed panel to mount. Selecting the current row must navigate too.
    requestAnimationFrame(() => {
      if (!returnButton.current?.getClientRects().length) return
      detailHeading.current?.focus({ preventScroll: true })
      detailHeading.current?.scrollIntoView({ block: 'start' })
    })
  }

  const returnToLead = () => {
    selectedView.current?.focus({ preventScroll: true })
    selectedView.current?.scrollIntoView({ block: 'center' })
  }

  const submitNewLead = createForm.onSubmit(async (values) => {
    if (!createOpened || creating) return
    setCreating(true)
    setCreateError('')
    try {
      const payload: BasicInput = {
        name: values.name.trim(),
        customerId: values.customerId,
        ownerId: metadata.isAdmin ? values.ownerId : metadata.userId,
        requirement: values.requirement.trim(),
        budget: values.budget.trim(),
        expectedDate: values.expectedDate,
      }
      const created = await writeProjects<{ id: string }>('/leads', payload, metadata.requestToken, 'post')
      // Leave the submitted fields intact through exit. The next open initializes a fresh form.
      setCreateOpened(false)
      notifications.show({ message: t('projects.leads.created_success'), color: 'teal' })
      setSelectedLeadId(created.id)
      if (page === 1) void mutate().catch(() => {})
      else setPage(1)
    } catch (err) {
      setCreateError(getApiErrorMessage(err, t('projects.common.load_error')))
    } finally {
      setCreating(false)
    }
  })

  return (
    <Stack gap="md" className={classes.leadWorkspace}>
      <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
        <Stack gap={2}>
          <Group gap="xs" align="center" wrap="wrap">
            <Title order={2}>{t('projects.leads.title')}</Title>
            <Badge variant="outline" color="gray" size="sm">
              {t(metadata.isAdmin ? 'projects.leads.scope_admin' : 'projects.leads.scope_mine')}
            </Badge>
          </Group>
          <Text size="sm" c="dimmed">
            {t('projects.leads.subtitle')}
          </Text>
        </Stack>

        <Button
          type="button"
          leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}
          onClick={() => {
            createForm.reset()
            createForm.setFieldValue('ownerId', metadata.userId)
            setCreateError('')
            setCreateOpened(true)
          }}
        >
          {t('projects.leads.create')}
        </Button>
      </Group>

      <Group gap="xs" wrap="nowrap">
        <SearchInput
          className={classes.searchInput}
          placeholder={t('projects.leads.search_placeholder')}
          maxLength={200}
          value={input}
          onChange={(event) => setInput(event.currentTarget.value)}
        />
        <RefreshButton
          label={t('projects.common.refresh')}
          disabled={pending}
          loading={isValidating && Boolean(data)}
          onClick={() => void mutate().catch(() => {})}
        />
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
          <div className={classes.leadSplit}>
            <Stack gap="sm" miw={0}>
              <div className={responsive.regular}>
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
                      <Table.Th>{t('projects.leads.col_lead')}</Table.Th>
                      <Table.Th>{t('projects.leads.col_owner')}</Table.Th>
                      <Table.Th>{t('projects.leads.col_status')}</Table.Th>
                      <Table.Th>{t('projects.leads.col_expected')}</Table.Th>
                      <Table.Th ta="right">{t('projects.leads.col_actions')}</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {data.items.map((lead) => {
                      const isSelected = selectedLead?.id === lead.id
                      return (
                        <Table.Tr
                          key={lead.id}
                          className={isSelected ? classes.selectedRow : undefined}
                          onClick={() => showLead(lead.id)}
                          style={{ cursor: 'pointer' }}
                        >
                          <Table.Td>
                            <Stack gap={2} miw={0}>
                              <Text size="sm" fw={600} className={responsive.primary}>
                                {lead.customerName}
                              </Text>
                              <Text size="xs">{lead.name}</Text>
                              <Text size="xs" ff="monospace" c="dimmed">
                                {lead.code}
                              </Text>
                            </Stack>
                          </Table.Td>
                          <Table.Td data-label={t('projects.leads.col_owner')}>
                            <Text size="sm">{lead.ownerName}</Text>
                          </Table.Td>
                          <Table.Td className={responsive.action}>
                            <Badge color={lead.projectId ? 'teal' : 'orange'} variant="light">
                              {t(lead.projectId ? 'projects.leads.status_converted' : 'projects.leads.status_pending')}
                            </Badge>
                          </Table.Td>
                          <Table.Td data-label={t('projects.leads.col_expected')}>
                            <Text size="sm" ff="monospace">
                              {lead.expectedDate}
                            </Text>
                          </Table.Td>
                          <Table.Td
                            ta="right"
                            className={classes.leadActions}
                            onClick={(event) => event.stopPropagation()}
                          >
                            <Group justify="flex-end" gap={4}>
                              <Button
                                ref={isSelected ? selectedView : undefined}
                                type="button"
                                size="xs"
                                variant="subtle"
                                onClick={() => showLead(lead.id)}
                              >
                                {t('projects.common.view')}
                              </Button>
                              {lead.projectId ? (
                                <Button component={Link} to={`/projects/${lead.projectId}`} size="xs" variant="subtle">
                                  {t('projects.leads.view_project')}
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="light"
                                  onClick={() => openConvert(lead.id)}
                                >
                                  {t('projects.leads.convert')}
                                </Button>
                              )}
                            </Group>
                          </Table.Td>
                        </Table.Tr>
                      )
                    })}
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
                {t('projects.leads.total', { count: data.total })}
              </ListFooter>
            </Stack>

            <Stack gap="md" className={classes.panel} aria-label={t('projects.leads.detail_title')}>
              {selectedLead ? (
                <>
                  <Group justify="space-between" gap="xs">
                    <Title ref={detailHeading} tabIndex={-1} order={4} className={classes.leadHeading}>
                      {t('projects.leads.detail_title')}
                    </Title>
                    <Button
                      ref={returnButton}
                      className={classes.returnToLead}
                      type="button"
                      size="xs"
                      variant="subtle"
                      onClick={returnToLead}
                    >
                      {t('projects.leads.back_to_row')}
                    </Button>
                    <ActionIcon
                      type="button"
                      aria-label={t('projects.common.cancel')}
                      onClick={() => {
                        returnToLead()
                        setSelectedLeadId('__none__')
                      }}
                    >
                      <Icon path={mdiClose} size={0.85} aria-hidden="true" />
                    </ActionIcon>
                  </Group>

                  <Group gap="xs" wrap="wrap">
                    <ProjectCodeBadge code={selectedLead.code} />
                    <Badge color={selectedLead.projectId ? 'teal' : 'orange'} variant="light">
                      {t(selectedLead.projectId ? 'projects.leads.status_converted' : 'projects.leads.status_pending')}
                    </Badge>
                  </Group>

                  <Stack gap={2}>
                    <Title order={4}>{selectedLead.customerName}</Title>
                    <Text size="sm" fw={500}>
                      {selectedLead.name}
                    </Text>
                  </Stack>

                  <Divider />

                  <dl className={classes.kvList}>
                    <dt>{t('projects.create.owner')}</dt>
                    <dd>{selectedLead.ownerName}</dd>
                    <dt>{t('projects.create.requirement')}</dt>
                    <dd className={classes.preserveLines}>{selectedLead.requirement}</dd>
                    <dt>{t('projects.create.expected_date')}</dt>
                    <dd>{selectedLead.expectedDate}</dd>
                    <dt>{t('projects.create.budget')}</dt>
                    <dd className={classes.preserveLines}>{selectedLead.budget}</dd>
                  </dl>

                  <Alert
                    color="gray"
                    variant="light"
                    icon={<Icon path={mdiInformationOutline} size={0.8} aria-hidden="true" />}
                  >
                    <Text size="xs">
                      {t(
                        selectedLead.projectId
                          ? 'projects.leads.converted_project_tip'
                          : 'projects.leads.detail_tip'
                      )}
                    </Text>
                  </Alert>

                  <Group justify="flex-end" mt="auto">
                    {selectedLead.projectId ? (
                      <Button component={Link} to={`/projects/${selectedLead.projectId}`}>
                        {t('projects.leads.view_project')}
                      </Button>
                    ) : (
                      <Button type="button" onClick={() => openConvert(selectedLead.id)}>
                        {t('projects.leads.convert')}
                      </Button>
                    )}
                  </Group>
                </>
              ) : (
                <Empty
                  appearance="compact"
                  mdiPath={mdiAccountMultiplePlusOutline}
                  description={t('projects.leads.detail_empty')}
                />
              )}
            </Stack>
          </div>
        ) : (
          <Empty appearance="panel" mdiPath={mdiAccountMultiplePlusOutline} description={t('projects.leads.empty')} />
        )
      ) : null}

      <DraggableModal
        opened={createOpened}
        onExitTransitionEnd={onExitTransitionEnd}
        onClose={() => {
          if (!creating) setCreateOpened(false)
        }}
        title={t('projects.leads.create_title')}
        size="lg"
        busy={creating}
        closeOnClickOutside={!creating}
        closeOnEscape={!creating}
        withCloseButton={!showSaving}
      >
        <form onSubmit={submitNewLead} aria-busy={creating}>
          <Stack gap="sm" inert={creating || undefined}>
            {createError && (
              <Alert color="red" role="alert">
                {createError}
              </Alert>
            )}
            <TextInput
              label={t('projects.create.name')}
              placeholder={t('projects.create.name_placeholder')}
              required
              maxLength={200}
              data-autofocus
              {...createForm.getInputProps('name')}
            />
            <CustomerSearchSelect
              label={t('projects.create.customer')}
              required
              value={createForm.values.customerId || null}
              error={createForm.errors.customerId}
              onChange={(val) => createForm.setFieldValue('customerId', val ?? '')}
            />
            <AppSelect
              label={t('projects.create.owner')}
              required
              searchable
              allowDeselect={false}
              disabled={!metadata.isAdmin}
              description={!metadata.isAdmin ? t('projects.create.owner_non_admin_hint') : undefined}
              data={ownerOptions}
              value={createForm.values.ownerId || null}
              error={createForm.errors.ownerId}
              onChange={(val) => createForm.setFieldValue('ownerId', val ?? metadata.userId)}
            />
            <Textarea
              label={t('projects.create.requirement')}
              placeholder={t('projects.create.requirement_placeholder')}
              required
              maxLength={4000}
              autosize
              minRows={3}
              {...createForm.getInputProps('requirement')}
            />
            <WorkDatePickerInput
              inDialog
              label={t('projects.create.expected_date')}
              required
              value={createForm.values.expectedDate || null}
              error={createForm.errors.expectedDate}
              onChange={(val) => createForm.setFieldValue('expectedDate', val ?? '')}
            />
            <Textarea
              label={t('projects.create.budget')}
              placeholder={t('projects.create.budget_placeholder')}
              required
              maxLength={2000}
              autosize
              minRows={2}
              {...createForm.getInputProps('budget')}
            />
            <FormActions
              onCancel={() => setCreateOpened(false)}
              cancelLabel={t('projects.common.cancel')}
              cancelDisabled={showSaving}
              submitLabel={t('projects.leads.create_submit')}
              saving={showSaving}
              mt="sm"
            />
          </Stack>
        </form>
      </DraggableModal>
    </Stack>
  )
}

function LeadConversion({
  leadId,
  list,
  firstPage,
  metadata,
  onCancel,
}: {
  leadId: string
  list: SWRResponse<PagedResponse<SalesLead>>
  firstPage: boolean
  metadata: ProjectMetadata
  onCancel: () => void
}) {
  const { t } = useTranslation()
  // The API searches names/codes, not IDs. Reuse the visible row, otherwise check
  // unfiltered pages in order without changing the list's search, page or selection.
  const [scanPage, setScanPage] = useState(0)
  const url = scanPage ? `${projectsBaseUrl}/leads?page=${scanPage}` : null
  const lookup = useSWR(url, loadProjectsData<PagedResponse<SalesLead>>, {
    keepPreviousData: false,
    dedupingInterval: 0,
    refreshInterval: 0,
    shouldRetryOnError: false,
  })
  const { data, error, isValidating, mutate } = scanPage ? lookup : list
  const lead = data?.items.find((item) => item.id === leadId)
  const current = scanPage || (firstPage ? 1 : 0)
  const missingRows = current > 0 && data && data.total > 0 && data.items.length === 0
  const more = data && (!current || current * projectsPageSize < data.total)
  const nextPage = !lead && !error && !isValidating && !missingRows && more ? current + 1 : 0
  useEffect(() => {
    if (nextPage) setScanPage(nextPage)
  }, [nextPage])

  if (lead && !isUnauthorizedError(error) && !isForbiddenError(error)) {
    return (
      <LeadConvertView
        lead={lead}
        metadata={metadata}
        onCancel={onCancel}
        onConverted={() => void mutate().catch(() => {})}
      />
    )
  }
  if (!error && (!data || isValidating || nextPage)) {
    return (
      <PendingRegion minHeight={240}>
        <Skeleton height={240} role="status" />
      </PendingRegion>
    )
  }
  return (
    <Stack gap="xs">
      {error || missingRows ? (
        <RetryNotice
          loading={isValidating}
          onRetry={() => void mutate().catch(() => {})}
          retryLabel={t('projects.common.retry')}
        >
          {t('projects.common.load_error')}
        </RetryNotice>
      ) : (
        <Alert color="orange" role="alert">
          <Text size="sm">{t('projects.common.not_found')}</Text>
        </Alert>
      )}
      <div>
        <Button type="button" size="xs" variant="default" onClick={onCancel}>
          {t('projects.common.back_to_leads')}
        </Button>
      </div>
    </Stack>
  )
}

function LeadConvertView({
  lead,
  metadata,
  onCancel,
  onConverted,
}: {
  lead: SalesLead
  metadata: ProjectMetadata
  onCancel: () => void
  onConverted: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const requiredMsg = t('projects.common.required')
  const form = useForm<BasicInput>({
    initialValues: {
      name: lead.name,
      customerId: lead.customerId,
      ownerId: metadata.isAdmin ? lead.ownerId : metadata.userId,
      requirement: lead.requirement,
      budget: lead.budget,
      expectedDate: lead.expectedDate,
    },
    validate: {
      name: (val) =>
        !val.trim()
          ? requiredMsg
          : val.trim().length > 200
            ? t('projects.common.max_length', { max: 200 })
            : null,
      customerId: (val) => (val ? null : requiredMsg),
      ownerId: (val) => (val ? null : requiredMsg),
      requirement: (val) =>
        !val.trim()
          ? requiredMsg
          : val.trim().length > 4000
            ? t('projects.common.max_length', { max: 4000 })
            : null,
      expectedDate: (val) => (val ? null : requiredMsg),
      budget: (val) =>
        !val.trim()
          ? requiredMsg
          : val.trim().length > 2000
            ? t('projects.common.max_length', { max: 2000 })
            : null,
    },
  })

  const ownerOptions = metadata.users.map((user) => ({ value: user.id, label: user.name }))

  const submit = form.onSubmit(async (values) => {
    if (saving) return
    setSaving(true)
    setSaveError('')
    try {
      const payload: BasicInput = {
        name: values.name.trim(),
        customerId: values.customerId,
        ownerId: metadata.isAdmin ? values.ownerId : metadata.userId,
        requirement: values.requirement.trim(),
        budget: values.budget.trim(),
        expectedDate: values.expectedDate,
      }
      const res = await writeProjects<{ id: string }>(`/leads/${lead.id}/convert`, payload, metadata.requestToken, 'post')
      notifications.show({ message: t('projects.leads.convert_page.success'), color: 'teal' })
      onConverted()
      void navigate(`/projects/${res.id}`)
    } catch (error) {
      setSaveError(getApiErrorMessage(error, t('projects.common.load_error')))
    } finally {
      setSaving(false)
    }
  })

  return (
    <Stack gap="md">
      <Breadcrumbs>
        <Anchor component={Link} to="/projects" size="sm">
          {t('projects.title')}
        </Anchor>
        <Anchor component="button" type="button" size="sm" onClick={onCancel}>
          {t('projects.leads.title')}
        </Anchor>
        <Text size="sm" c="dimmed">
          {t('projects.leads.convert_page.title')}
        </Text>
      </Breadcrumbs>

      <Stack gap={2}>
        <Title order={2}>{t('projects.leads.convert_page.title')}</Title>
        <Text size="sm" c="dimmed">
          {t('projects.leads.convert_page.subtitle')}
        </Text>
      </Stack>

      <Divider />

      <form onSubmit={submit} aria-busy={saving}>
        <Stack gap="md" inert={saving || undefined}>
          {saveError && (
            <Alert color="red" role="alert">
              {saveError}
            </Alert>
          )}

          <div className={classes.twoColReverse}>
            <Stack gap="md" className={classes.panel}>
              <Title order={4}>{t('projects.leads.convert_page.source_card')}</Title>
              <dl className={classes.kvList}>
                <dt>{t('projects.leads.convert_page.lead_code')}</dt>
                <dd>
                  <ProjectCodeBadge code={lead.code} />
                </dd>
                <dt>{t('projects.create.customer')}</dt>
                <dd>{lead.customerName}</dd>
              </dl>
              <details className={classes.leadSource}>
                <summary>{t('projects.leads.convert_page.original')}</summary>
                <dl className={classes.kvList}>
                  <dt>{t('projects.leads.convert_page.lead_name')}</dt>
                  <dd>{lead.name}</dd>
                  <dt>{t('projects.create.requirement')}</dt>
                  <dd className={classes.preserveLines}>{lead.requirement}</dd>
                  <dt>{t('projects.create.budget')}</dt>
                  <dd className={classes.preserveLines}>{lead.budget}</dd>
                  <dt>{t('projects.create.expected_date')}</dt>
                  <dd>{lead.expectedDate}</dd>
                  <dt>{t('projects.create.owner')}</dt>
                  <dd>{lead.ownerName}</dd>
                  <dt>{t('projects.leads.col_status')}</dt>
                  <dd>
                    <Badge color={lead.projectId ? 'teal' : 'orange'} variant="light">
                      {t(lead.projectId ? 'projects.leads.status_converted' : 'projects.leads.status_pending')}
                    </Badge>
                  </dd>
                </dl>
              </details>
            </Stack>

            <Stack gap="md" className={classes.panel}>
              <Group justify="space-between" align="center" wrap="wrap">
                <Title order={4}>{t('projects.leads.convert_page.project_card')}</Title>
                <Text size="xs" c="dimmed">
                  {t('projects.source.lead')} · {lead.code}
                </Text>
              </Group>

              <TextInput
                label={t('projects.create.name')}
                required
                maxLength={200}
                {...form.getInputProps('name')}
              />

              <div className={classes.formRow2}>
                <CustomerSearchSelect
                  label={t('projects.create.customer')}
                  required
                  value={form.values.customerId || null}
                  fallbackName={lead.customerName}
                  error={form.errors.customerId}
                  onChange={(val) => form.setFieldValue('customerId', val ?? '')}
                />

                <AppSelect
                  label={t('projects.create.owner')}
                  required
                  searchable
                  allowDeselect={false}
                  disabled={!metadata.isAdmin}
                  inputWrapperOrder={fieldOrder}
                  description={!metadata.isAdmin ? t('projects.create.owner_non_admin_hint') : undefined}
                  data={ownerOptions}
                  value={form.values.ownerId || null}
                  error={form.errors.ownerId}
                  onChange={(val) => form.setFieldValue('ownerId', val ?? metadata.userId)}
                />
              </div>

              <Textarea
                label={t('projects.create.requirement')}
                required
                maxLength={4000}
                autosize
                minRows={3}
                {...form.getInputProps('requirement')}
              />

              <WorkDatePickerInput
                label={t('projects.create.expected_date')}
                required
                value={form.values.expectedDate || null}
                error={form.errors.expectedDate}
                onChange={(val) => form.setFieldValue('expectedDate', val ?? '')}
              />

              <Textarea
                label={t('projects.create.budget')}
                required
                maxLength={2000}
                autosize
                minRows={2}
                {...form.getInputProps('budget')}
              />

              <Alert
                color="gray"
                variant="light"
                title={t('projects.leads.convert_page.info_title')}
                icon={<Icon path={mdiInformationOutline} size={0.85} aria-hidden="true" />}
              >
                <Text size="sm">{t('projects.leads.convert_page.info_desc')}</Text>
              </Alert>
            </Stack>
          </div>

          <FormActions
            onCancel={onCancel}
            cancelLabel={t('projects.common.back_to_leads')}
            submitLabel={t('projects.leads.convert_page.submit')}
            saving={saving}
          />
        </Stack>
      </form>
    </Stack>
  )
}
