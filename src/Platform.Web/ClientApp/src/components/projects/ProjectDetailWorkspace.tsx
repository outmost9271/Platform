import {
  Alert,
  Anchor,
  Breadcrumbs,
  Button,
  Divider,
  Group,
  Skeleton,
  Stack,
  Tabs,
  Text,
  Title,
} from '@mantine/core'
import {
  mdiArrowLeft,
  mdiCheck,
  mdiPencilOutline,
  mdiRefresh,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useSearchParams } from 'react-router'
import useSWR from 'swr'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { usePageTitle } from '@Hooks/usePageTitle'
import classes from '@Styles/Projects.module.css'
import { approvalChainState } from './approvalChain'
import { ApprovalReviewPanel } from './ApprovalReviewPanel'
import { ProjectBasicInfoPanel } from './ProjectBasicInfoPanel'
import { ProjectResultBadge, ProjectSource } from './ProjectBadges'
import { CompletedSummaryPanel, ProjectCompletionForm } from './ProjectCompletionView'
import { cleanDraft, type DraftStatus, ProjectDraftContext, useProjectDraftStatus, useProjectLeaveGuard } from './ProjectDraftGuard'
import { ProjectHistoryPanel } from './ProjectHistoryPanel'
import { ProjectQuoteSection } from './ProjectQuoteSection'
import rows from './ProjectRows.module.css'
import { HistoricalStageCard, StageWorkspacePanel } from './StageWorkspacePanel'
import { projectEditorScope, useProjectSession } from './useProjectSession'
import {
  type ApprovalConfiguration,
  createConflictReload,
  formatMoney,
  isNotFoundError,
  isProjectUnavailable,
  loadProjectsData,
  type ProjectDetail,
  type ProjectMetadata,
  projectsBaseUrl,
} from './projectApi'

type DetailTab = 'stage' | 'completion' | 'stages' | 'basic' | 'quote' | 'history'

interface DetailProps {
  projectId: string
  metadata: ProjectMetadata
}

export function ProjectDetailWorkspace(props: DetailProps) {
  const [params] = useSearchParams()
  const scope = `${props.metadata.userId}:${projectEditorScope(params)}`
  const [editor, setEditor] = useState(scope)
  const [draft, setStatus] = useState(cleanDraft)
  if (editor !== scope) {
    setEditor(scope)
    setStatus(cleanDraft)
  }
  const { dialog, bypass } = useProjectLeaveGuard(draft)
  return (
    <ProjectDraftContext value={{ setStatus, bypass }}>
      <ProjectDetailContent key={props.metadata.userId} {...props} draft={draft} />
      {dialog}
    </ProjectDraftContext>
  )
}

function ProjectDetailContent({ projectId, metadata, draft }: DetailProps & { draft: DraftStatus }) {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { state } = useLocation()
  const projectUrl = `${projectsBaseUrl}/${projectId}`
  const { bind, isCurrent } = useProjectSession(metadata.userId, projectUrl)
  const [refreshing, setRefreshing] = useState(false)
  const [baseline, setBaseline] = useState<{ project: ProjectDetail; key: number }>()
  const locked = draft.dirty || draft.busy || draft.conflict
  const { data, error, isValidating, mutate } = useSWR(projectUrl, loadProjectsData<ProjectDetail>, {
    keepPreviousData: false,
    refreshInterval: 0,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
  })

  // Ordinary reads may advance a clean editor only. A changed stage or quotation must not
  // unmount an active editor; it still sees the actual version for conflict detection.
  if (data && (!baseline || (!locked && data !== baseline.project && data.version >= baseline.project.version))) {
    const key = baseline && data.version === baseline.project.version ? baseline.key : data.version
    setBaseline({ project: data, key })
  }
  const project = data && !isProjectUnavailable(error) ? baseline?.project ?? data : undefined
  // A conflict reload may complete the project and remove the last editor without navigation.
  useProjectDraftStatus(false, false, false, !project || project.stage === 6)
  const refresh = async () => {
    if (locked || isValidating || refreshing) return
    setRefreshing(true)
    try {
      await mutate()
    } finally {
      setRefreshing(false)
    }
  }

  const config = useSWR(
    project && project.stage === 5 ? `${projectsBaseUrl}/approval-settings` : null,
    loadProjectsData<ApprovalConfiguration>,
    {
      keepPreviousData: false,
      refreshInterval: 0,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      shouldRetryOnError: false,
    }
  )

  const approvalChain = {
    ...approvalChainState(config.data, config.error, config.isValidating),
    retry: () => void config.mutate().catch(() => {}),
    retrying: config.isValidating,
  }

  usePageTitle(project ? `${project.name} - ${t('projects.detail.title')}` : t('projects.detail.title'))

  const [selectedHistoryStage, setSelectedHistoryStage] = useState<number | null>(null)
  const viewingStage = project
    ? selectedHistoryStage !== null && selectedHistoryStage < project.stage
      ? selectedHistoryStage
      : Math.min(project.stage, 5)
    : 1

  const handleSelectStage = (stage: number) => {
    if (!project) return
    setSelectedHistoryStage(stage < project.stage ? stage : null)
  }

  const updateParams = (updater: (next: URLSearchParams) => void) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      updater(next)
      return next
    }, { state })
  }

  if (!project && !error) {
    return (
      <PendingRegion minHeight={240}>
        <Stack gap="md" role="status" aria-label={t('projects.common.loading')}>
          <Skeleton height={32} width="45%" />
          <Skeleton height={18} width="65%" />
          <Skeleton height={36} />
        </Stack>
      </PendingRegion>
    )
  }

  if (error && !project) {
    if (isNotFoundError(error)) {
      return (
        <Alert color="orange" role="alert">
          <Stack gap="xs">
            <Text size="sm">{t('projects.common.not_found')}</Text>
            <div>
              <Button component={Link} to="/projects" state={state} size="xs" variant="default">
                {t('projects.common.back_to_list')}
              </Button>
            </div>
          </Stack>
        </Alert>
      )
    }
    return (
      <Stack gap="xs">
        <RetryNotice
          loading={isValidating}
          onRetry={() => void mutate().catch(() => {})}
          retryLabel={t('projects.common.retry')}
        >
          {t('projects.common.load_error')}
        </RetryNotice>
        <div>
          <Button component={Link} to="/projects" state={state} size="xs" variant="default">
            {t('projects.common.back_to_list')}
          </Button>
        </div>
      </Stack>
    )
  }

  if (!project) return null

  const latestVersion = Math.max(project.version, data?.version ?? 0)
  const canWrite = metadata.isAdmin || (project.ownerId === metadata.userId && data?.ownerId === metadata.userId)
  const isCompleted = project.stage === 6
  const mode = searchParams.get('mode')
  const rawTab = searchParams.get('tab') as DetailTab | null
  const quoteEditing = searchParams.get('edit') === '1'
  const revParam = searchParams.get('rev')
  const selectedRevision = revParam === null ? null : Number(revParam)

  const validTabs: DetailTab[] = isCompleted
    ? ['completion', 'basic', 'stages', 'quote', 'history']
    : ['stage', 'basic', 'quote', 'history']
  const activeTab: DetailTab = rawTab && validTabs.includes(rawTab) ? rawTab : validTabs[0]

  const setTab = (tab: DetailTab, extra?: (next: URLSearchParams) => void) => {
    updateParams((next) => {
      next.delete('mode')
      next.delete('edit')
      if (tab !== 'quote') next.delete('rev')
      next.set('tab', tab)
      extra?.(next)
    })
  }

  const accept = (updated: ProjectDetail) => {
    setBaseline({ project: updated, key: baseline?.key ?? project.version })
  }
  const handleProjectUpdated = (updated: ProjectDetail) => {
    if (!isCurrent(updated.version)) return false
    accept(updated)
    void mutate(updated, { revalidate: false })
    return true
  }

  const reload = createConflictReload(projectUrl, project, mutate, isCurrent)
  const handleReloadProject = async (baseVersion: number) => {
    const latest = await reload(baseVersion)
    if (latest) accept(latest)
    return latest
  }

  // Dedicated Approval Review Mode (triggered from project detail when current user is pending approver)
  if (mode === 'review') {
    const reviewRev = selectedRevision ?? project.content.quotes.at(-1)?.revision ?? 1
    return (
      <ApprovalReviewPanel
        projectId={project.id}
        revision={reviewRev}
        metadata={metadata}
        backLabel={t('projects.common.back_to_project')}
        onBack={() => setTab('quote')}
      />
    )
  }

  // Dedicated Project Completion Form Mode (Image 16)
  if (mode === 'complete' && canWrite && !isCompleted) {
    return (
      <Stack ref={bind} gap="md">
        <Breadcrumbs>
          <Anchor component={Link} to="/projects" state={state} size="sm">
            {t('projects.title')}
          </Anchor>
          <Anchor component="button" type="button" size="sm" onClick={() => setTab('stage')}>
            {project.name}
          </Anchor>
          <Text size="sm" c="dimmed">
            {t('projects.detail.complete.title')}
          </Text>
        </Breadcrumbs>

        <ProjectCompletionForm
          key={`${project.id}-${project.stage}`}
          project={project}
          metadata={metadata}
          onCancel={() => setTab('stage')}
          onCompleted={(updated) => {
            if (!handleProjectUpdated(updated)) return false
            setTab('completion')
            return true
          }}
          onReloadProject={handleReloadProject}
        />
      </Stack>
    )
  }

  const latestQuote = project.content.quotes.at(-1)
  const steps = [
    ...metadata.stages.map((s) => ({ number: s.number, name: s.name })),
    { number: 6, name: t('projects.stages.completed') },
  ]

  return (
    <Stack ref={bind} gap="md">
      <Breadcrumbs>
        <Anchor component={Link} to="/projects" state={state} size="sm">
          {t('projects.title')}
        </Anchor>
        <Text size="sm" c="dimmed">
          {t('projects.detail.title')}
        </Text>
      </Breadcrumbs>

      {/* Project Header */}
      <Stack gap={4} className={rows.header}>
        <Group justify="space-between" gap="sm">
          <Group gap="xs" miw={0}>
            <Title order={2}>{project.name}</Title>
            <ProjectResultBadge result={project.result} />
          </Group>
          <Group gap="xs">
            <Button
              type="button"
              size="xs"
              variant="default"
              loading={refreshing}
              disabled={locked || isValidating}
              title={locked ? t('projects.common.refresh_locked') : undefined}
              leftSection={<Icon path={mdiRefresh} size={0.75} aria-hidden="true" />}
              onClick={() => void refresh().catch(() => {})}
            >
              {t('projects.common.refresh')}
            </Button>
            {!isCompleted && canWrite && activeTab !== 'basic' && (
              <Button
                type="button"
                size="xs"
                variant="default"
                leftSection={<Icon path={mdiPencilOutline} size={0.75} aria-hidden="true" />}
                onClick={() => setTab('basic')}
              >
                {t('projects.detail.edit_basic')}
              </Button>
            )}
            <Button
              component={Link}
              to="/projects"
              state={state}
              size="xs"
              variant="subtle"
              leftSection={<Icon path={mdiArrowLeft} size={0.75} aria-hidden="true" />}
            >
              {t('projects.common.back_to_list')}
            </Button>
          </Group>
        </Group>
        <Group gap="md">
          <Text size="sm" ff="monospace" c="dimmed">
            {project.code}
          </Text>
          <Text size="sm">{project.customerName}</Text>
          <Text size="sm" c="dimmed">
            {t('projects.create.owner')}：{project.ownerName}
          </Text>
        </Group>
        <Group gap="md" mt={2}>
          <ProjectSource leadCode={project.leadCode} withLabel />
          <Text size="xs" c="dimmed">
            {t('projects.detail.expected_label')}：{project.expectedDate}
          </Text>
          {latestQuote && activeTab !== 'quote' && activeTab !== 'history' && (
            <Text size="xs" fw={600}>
              {t('projects.detail.quote_total_label', {
                rev: latestQuote.revision,
                amount: formatMoney(latestQuote.total),
              })}
            </Text>
          )}
        </Group>
      </Stack>

      {error && <Alert color="red" role="alert">{t('projects.common.load_error')}</Alert>}

      {/* 6-Step Horizontal Stage Stepper */}
      <nav aria-label={t('projects.detail.tabs.stage')} className={classes.stepper}>
        {steps.map((step, index) => {
          const done = step.number < project.stage || (isCompleted && step.number === 6)
          const current = step.number === project.stage
          const inspecting = !isCompleted && activeTab === 'stage' && viewingStage === step.number
          const clickable = step.number <= project.stage && step.number <= 5
          return (
            <div key={step.number} className={classes.stepWrapper}>
              <button
                type="button"
                className={classes.stepButton}
                disabled={!clickable}
                aria-current={current ? 'step' : undefined}
                data-done={done || undefined}
                data-current={current || undefined}
                data-inspecting={inspecting || undefined}
                onClick={() => {
                  if (!clickable) return
                  handleSelectStage(step.number)
                  if (isCompleted) {
                    setTab('stages')
                  } else {
                    setTab('stage')
                  }
                }}
              >
                <span className={classes.stepCircle} aria-hidden="true">
                  {done ? <Icon path={mdiCheck} size={0.65} /> : step.number}
                </span>
                <span className={classes.stepLabel}>{step.name}</span>
              </button>
              {index < steps.length - 1 && (
                <div className={classes.stepConnector} data-done={step.number < project.stage || undefined} />
              )}
            </div>
          )
        })}
      </nav>

      <Divider />

      {/* Detail Sub-tabs */}
      <Tabs key={baseline?.key} keepMounted={false} value={activeTab} onChange={(val) => val && setTab(val as DetailTab)}>
        <Tabs.List mb="md">
          {isCompleted ? (
            <>
              <Tabs.Tab value="completion">{t('projects.detail.tabs.completion')}</Tabs.Tab>
              <Tabs.Tab value="basic">{t('projects.detail.tabs.basic')}</Tabs.Tab>
              <Tabs.Tab value="stages">{t('projects.detail.tabs.stages')}</Tabs.Tab>
              <Tabs.Tab value="quote">{t('projects.detail.tabs.quote')}</Tabs.Tab>
              <Tabs.Tab value="history">{t('projects.detail.tabs.history')}</Tabs.Tab>
            </>
          ) : (
            <>
              <Tabs.Tab value="stage">{t('projects.detail.tabs.stage')}</Tabs.Tab>
              <Tabs.Tab value="basic">{t('projects.detail.tabs.basic')}</Tabs.Tab>
              <Tabs.Tab value="quote">{t('projects.detail.tabs.quote')}</Tabs.Tab>
              <Tabs.Tab value="history">{t('projects.detail.tabs.history')}</Tabs.Tab>
            </>
          )}
        </Tabs.List>

        {!isCompleted && (
          <Tabs.Panel value="stage" inert={(canWrite && isValidating) || undefined}>
            <StageWorkspacePanel
              key={`${project.id}-${project.stage}`}
              project={project}
              metadata={metadata}
              latestVersion={latestVersion}
              approvalChain={approvalChain}
              viewingStage={viewingStage}
              canWrite={canWrite}
              onSelectStage={handleSelectStage}
              onProjectUpdated={handleProjectUpdated}
              onReloadProject={handleReloadProject}
              onOpenBasicTab={() => setTab('basic')}
              onOpenQuoteTab={() => setTab('quote')}
              onOpenQuoteEditor={() =>
                setTab('quote', (next) => {
                  next.delete('rev')
                  next.set('edit', '1')
                })
              }
              onOpenCompleteForm={() =>
                updateParams((next) => {
                  next.set('mode', 'complete')
                  next.delete('edit')
                })
              }
              onOpenApprovalReview={(rev) =>
                updateParams((next) => {
                  next.set('mode', 'review')
                  next.set('rev', String(rev))
                })
              }
            />
          </Tabs.Panel>
        )}

        {isCompleted && (
          <Tabs.Panel value="completion">
            <CompletedSummaryPanel
              project={project}
              metadata={metadata}
              onOpenQuoteTab={() => setTab('quote')}
              onOpenHistoryTab={() => setTab('history')}
            />
          </Tabs.Panel>
        )}

        {isCompleted && (
          <Tabs.Panel value="stages">
            <Stack gap="md">
              {metadata.stages.map((stageDef) => (
                <HistoricalStageCard key={stageDef.number} project={project} stageDef={stageDef} />
              ))}
            </Stack>
          </Tabs.Panel>
        )}

        <Tabs.Panel value="basic" inert={(canWrite && !isCompleted && isValidating) || undefined}>
          <ProjectBasicInfoPanel
            key={project.id}
            latestVersion={latestVersion}
            project={project}
            metadata={metadata}
            canWrite={canWrite}
            onProjectUpdated={handleProjectUpdated}
            onReloadProject={handleReloadProject}
          />
        </Tabs.Panel>

        <Tabs.Panel value="quote" inert={(canWrite && !isCompleted && isValidating) || undefined}>
          <ProjectQuoteSection
            key={project.id}
            project={project}
            metadata={metadata}
            latestVersion={latestVersion}
            approvalChain={approvalChain}
            canWrite={canWrite}
            editing={quoteEditing}
            selectedRevision={selectedRevision}
            onSelectRevision={(rev) =>
              updateParams((next) => {
                next.set('tab', 'quote')
                next.set('rev', String(rev))
                next.delete('edit')
              })
            }
            onToggleEditing={(nextEditing, revision) =>
              updateParams((next) => {
                next.set('tab', 'quote')
                if (revision !== undefined) next.set('rev', String(revision))
                if (nextEditing) next.set('edit', '1')
                else next.delete('edit')
              })
            }
            onProjectUpdated={handleProjectUpdated}
            onReloadProject={handleReloadProject}
            onOpenApprovalReview={(rev) =>
              updateParams((next) => {
                next.set('mode', 'review')
                next.set('rev', String(rev))
              })
            }
            onBackToStage={() => setTab('stage')}
          />
        </Tabs.Panel>

        <Tabs.Panel value="history">
          <ProjectHistoryPanel
            project={project}
            metadata={metadata}
            onInspectQuoteRevision={(rev) =>
              setTab('quote', (next) => {
                next.set('rev', String(rev))
              })
            }
          />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  )
}
