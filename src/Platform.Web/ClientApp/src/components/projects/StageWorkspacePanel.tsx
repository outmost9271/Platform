import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Divider,
  Group,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import {
  mdiAlertCircleOutline,
  mdiArrowRight,
  mdiCheckCircleOutline,
  mdiClockOutline,
  mdiContentSaveOutline,
  mdiFileDocumentEditOutline,
  mdiInformationOutline,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { FormActions } from '@Components/ui/FormActions'
import classes from '@Styles/Projects.module.css'
import { ApprovalStepBadge, ConflictAlert, QuoteStatusBadge } from './ProjectBadges'
import { useProjectDraftStatus } from './ProjectDraftGuard'
import {
  type ApprovalConfiguration,
  formatDateTime,
  formatMoney,
  getApiErrorMessage,
  isConflictError,
  type ProjectDetail,
  type ProjectMetadata,
  resolveUserName,
  type StageDefinition,
  writeProjects,
} from './projectApi'

interface StageDraftState {
  fields: Record<string, string>
  completedTasks: string[]
}

function buildStageDraft(project: ProjectDetail, stageDef: StageDefinition): StageDraftState {
  const saved = project.content.stages[String(stageDef.number)]
  const fields: Record<string, string> = {}
  for (const field of stageDef.fields) {
    fields[field] = saved?.fields?.[field] ?? ''
  }
  const completedTasks = (saved?.completedTasks ?? []).filter((task) => stageDef.tasks.includes(task))
  return { fields, completedTasks }
}

function isDraftEqual(a: StageDraftState, b: StageDraftState, stageDef: StageDefinition): boolean {
  for (const field of stageDef.fields) {
    if ((a.fields[field] ?? '') !== (b.fields[field] ?? '')) return false
  }
  if (a.completedTasks.length !== b.completedTasks.length) return false
  return a.completedTasks.every((task) => b.completedTasks.includes(task))
}

const shortTextFields = new Set(['采购方式', '关键时间'])

export function StageWorkspacePanel({
  project,
  metadata,
  approvalConfig,
  viewingStage,
  canWrite,
  onSelectStage,
  onProjectUpdated,
  onReloadProject,
  onOpenBasicTab,
  onOpenQuoteTab,
  onOpenQuoteEditor,
  onOpenCompleteForm,
  onOpenApprovalReview,
}: {
  project: ProjectDetail
  metadata: ProjectMetadata
  approvalConfig?: ApprovalConfiguration
  viewingStage: number
  canWrite: boolean
  onSelectStage: (stage: number) => void
  onProjectUpdated: (next: ProjectDetail) => void
  onReloadProject: (baseVersion: number) => Promise<ProjectDetail | undefined>
  onOpenBasicTab: () => void
  onOpenQuoteTab: () => void
  onOpenQuoteEditor: () => void
  onOpenCompleteForm: () => void
  onOpenApprovalReview: (revision: number) => void
}) {
  const { t } = useTranslation()
  const isHistoryView = viewingStage < project.stage || project.stage === 6
  // Reading a historical record must never change the edit baseline for the current stage.
  const stageDef = metadata.stages.find((s) => s.number === project.stage) ?? metadata.stages[0]
  const nextStageDef = metadata.stages.find((s) => s.number === project.stage + 1)

  const initialDraft = buildStageDraft(project, stageDef)
  const [draft, setDraft] = useState<StageDraftState>(initialDraft)
  const [savedSnapshot, setSavedSnapshot] = useState<StageDraftState>(initialDraft)
  const [baseVersion, setBaseVersion] = useState<number>(project.version)
  const [saving, setSaving] = useState(false)
  const [advancing, setAdvancing] = useState(false)
  const [revising, setRevising] = useState(false)
  const [confirmReviseOpen, setConfirmReviseOpen] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [serverConflictMsg, setServerConflictMsg] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const dirty = !isDraftEqual(draft, savedSnapshot, stageDef)
  const hasVersionDrift = !isHistoryView && project.version !== baseVersion
  const conflictMsg = serverConflictMsg || (hasVersionDrift ? t('projects.common.conflict_hint') : '')
  const hasConflict = Boolean(conflictMsg)
  const editable = canWrite && !isHistoryView && project.stage <= 5
  const busy = saving || advancing || revising || refreshing
  useProjectDraftStatus(dirty, busy)

  const handleExplicitRefresh = async () => {
    setRefreshing(true)
    try {
      const latest = await onReloadProject(baseVersion)
      if (latest) {
        const latestDef = metadata.stages.find((s) => s.number === latest.stage) ?? stageDef
        const latestDraft = buildStageDraft(latest, latestDef)
        setDraft(latestDraft)
        setSavedSnapshot(latestDraft)
        setBaseVersion(latest.version)
        setServerConflictMsg('')
        setErrorMsg('')
      } else {
        setErrorMsg(t('projects.common.reload_error'))
      }
    } finally {
      setRefreshing(false)
    }
  }

  const handleSaveStage = async () => {
    if (!editable || busy || hasConflict) return
    for (const field of stageDef.fields) {
      if ((draft.fields[field] ?? '').length > 4000) {
        setErrorMsg(`${field}：${t('projects.common.max_length', { max: 4000 })}`)
        return
      }
    }
    setSaving(true)
    setErrorMsg('')
    setServerConflictMsg('')
    try {
      const updated = await writeProjects<ProjectDetail>(
        `/${project.id}/stage`,
        {
          version: baseVersion,
          stage: project.stage,
          fields: draft.fields,
          completedTasks: draft.completedTasks,
        },
        metadata.requestToken,
        'put'
      )
      onProjectUpdated(updated)
      const nextDraft = buildStageDraft(updated, stageDef)
      setDraft(nextDraft)
      setSavedSnapshot(nextDraft)
      setBaseVersion(updated.version)
      notifications.show({ message: t('projects.detail.stage.saved_success'), color: 'teal' })
    } catch (err) {
      if (isConflictError(err)) {
        setServerConflictMsg(getApiErrorMessage(err, t('projects.common.conflict_hint')))
      } else {
        setErrorMsg(getApiErrorMessage(err, t('projects.common.load_error')))
      }
    } finally {
      setSaving(false)
    }
  }

  const handleAdvanceStage = async () => {
    if (!editable || busy || hasConflict || dirty || !project.stageReady || project.stage >= 5) return
    setAdvancing(true)
    setErrorMsg('')
    setServerConflictMsg('')
    try {
      const updated = await writeProjects<ProjectDetail>(
        `/${project.id}/advance`,
        { version: baseVersion },
        metadata.requestToken,
        'post'
      )
      onProjectUpdated(updated)
      setBaseVersion(updated.version)
      onSelectStage(updated.stage)
      notifications.show({
        message: t('projects.detail.stage.advanced_success', {
          next: nextStageDef?.name ?? `阶段 ${updated.stage}`,
        }),
        color: 'teal',
      })
    } catch (err) {
      if (isConflictError(err)) {
        setServerConflictMsg(getApiErrorMessage(err, t('projects.common.conflict_hint')))
      } else {
        setErrorMsg(getApiErrorMessage(err, t('projects.common.load_error')))
      }
    } finally {
      setAdvancing(false)
    }
  }

  const handleReviseQuote = async () => {
    if (!canWrite || busy || hasConflict || project.stage !== 5) return
    setRevising(true)
    setErrorMsg('')
    setServerConflictMsg('')
    try {
      const updated = await writeProjects<ProjectDetail>(
        `/${project.id}/quote/revise`,
        { version: baseVersion },
        metadata.requestToken,
        'post'
      )
      setConfirmReviseOpen(false)
      onProjectUpdated(updated)
      setBaseVersion(updated.version)
      const latestQuote = updated.content.quotes.at(-1)
      notifications.show({
        message: t('projects.detail.quote.revise_success', { rev: latestQuote?.revision ?? 1 }),
        color: 'teal',
      })
      onOpenQuoteEditor()
    } catch (err) {
      setConfirmReviseOpen(false)
      if (isConflictError(err)) {
        setServerConflictMsg(getApiErrorMessage(err, t('projects.common.conflict_hint')))
      } else {
        setErrorMsg(getApiErrorMessage(err, t('projects.common.load_error')))
      }
    } finally {
      setRevising(false)
    }
  }

  const toggleTask = (task: string, checked: boolean) => {
    setDraft((prev) => ({
      ...prev,
      completedTasks: checked
        ? [...new Set([...prev.completedTasks, task])]
        : prev.completedTasks.filter((item) => item !== task),
    }))
  }

  const recentEvents = [...project.content.events]
    .reverse()
    .filter((evt) => evt.type === 'stage' || evt.type === 'advance' || evt.type === 'create')
    .slice(0, 3)

  const latestQuote = project.content.quotes.at(-1)
  const activePendingStepIndex = latestQuote?.status === 'pending'
    ? latestQuote.steps.findIndex((step) => step.status === 'pending')
    : -1
  const activePendingStep = activePendingStepIndex >= 0 ? latestQuote?.steps[activePendingStepIndex] : undefined
  const isCurrentUserApprover = Boolean(
    metadata.canApprove &&
      project.stage === 5 &&
      latestQuote?.status === 'pending' &&
      activePendingStep?.userId === metadata.userId
  )
  const configSteps = approvalConfig?.steps ?? []

  if (isHistoryView) {
    const historicalStage = metadata.stages.find((s) => s.number === viewingStage) ?? metadata.stages[0]
    return (
      <Stack gap="md">
        <Alert color="blue" variant="light" icon={<Icon path={mdiInformationOutline} size={0.85} aria-hidden="true" />}>
          <Group justify="space-between" align="center" wrap="wrap" gap="sm">
            <Text size="sm">
              {t('projects.detail.stage.readonly_history_banner', { name: historicalStage.name })}
            </Text>
            {project.stage <= 5 && (
              <Button type="button" size="xs" variant="default" onClick={() => onSelectStage(project.stage)}>
                {t('projects.detail.stage.back_to_current')}
              </Button>
            )}
          </Group>
        </Alert>
        <HistoricalStageCard project={project} stageDef={historicalStage} />
      </Stack>
    )
  }

  // Stage 5: Parallel Bidding Strategy & Quote Approval Workspace (Images 09 & 15)
  if (project.stage === 5) {
    const doneTasks = draft.completedTasks.length
    const totalTasks = stageDef.tasks.length
    const stagesComplete = project.stageReady && !dirty
    const quoteApproved = latestQuote?.status === 'approved'

    return (
      <Stack gap="md">
        {!canWrite && (
          <Alert color="gray" variant="light" icon={<Icon path={mdiInformationOutline} size={0.85} aria-hidden="true" />}>
            <Text size="sm">{t('projects.common.readonly_notice')}</Text>
          </Alert>
        )}

        {conflictMsg && (
          <ConflictAlert message={conflictMsg} onRefresh={handleExplicitRefresh} refreshing={refreshing} />
        )}
        {errorMsg && (
          <Alert color="red" role="alert">
            {errorMsg}
          </Alert>
        )}

        <div className={classes.twoColEqual}>
          {/* Left: Bidding Strategy & Materials */}
          <Stack gap="md" className={classes.panel} aria-busy={busy}>
            <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
              <Stack gap={2}>
                <Title order={4}>{t('projects.detail.stage.bidding_title')}</Title>
                <Text size="xs" c="dimmed">
                  {t('projects.detail.stage.bidding_subtitle')}
                </Text>
              </Stack>
              {editable && (
                <Button
                  type="button"
                  size="xs"
                  variant={dirty ? 'filled' : 'default'}
                  loading={saving}
                  disabled={busy || hasConflict}
                  leftSection={<Icon path={mdiContentSaveOutline} size={0.75} aria-hidden="true" />}
                  onClick={handleSaveStage}
                >
                  {t('projects.detail.stage.save')}
                </Button>
              )}
            </Group>

            <Stack gap="sm" inert={busy || undefined}>
              {stageDef.fields.map((field) => (
                <Textarea
                  key={field}
                  label={field}
                  required
                  maxLength={4000}
                  autosize
                  minRows={3}
                  disabled={!editable}
                  value={draft.fields[field] ?? ''}
                  onChange={(event) => {
                    const value = event.currentTarget.value
                    setDraft((prev) => ({ ...prev, fields: { ...prev.fields, [field]: value } }))
                  }}
                />
              ))}

              <Divider />

              <Group justify="space-between" align="center">
                <Text size="sm" fw={600}>
                  {t('projects.detail.stage.checklist_title')}
                </Text>
                <Badge color={doneTasks === totalTasks ? 'teal' : 'gray'} variant="light" size="sm">
                  {t('projects.detail.stage.checklist_progress', { done: doneTasks, total: totalTasks })}
                </Badge>
              </Group>

              <Stack gap="xs">
                {stageDef.tasks.map((task) => (
                  <Checkbox
                    key={task}
                    label={task}
                    disabled={!editable}
                    checked={draft.completedTasks.includes(task)}
                    onChange={(event) => toggleTask(task, event.currentTarget.checked)}
                  />
                ))}
              </Stack>
            </Stack>
          </Stack>

          {/* Right: Quotation Approval Live Status */}
          <Stack gap="md" className={classes.panel}>
            <Group justify="space-between" align="center" wrap="wrap" gap="xs">
              <Title order={4}>{t('projects.detail.stage.quote_panel_title')}</Title>
              <QuoteStatusBadge status={latestQuote?.status ?? 'none'} />
            </Group>

            {!latestQuote && (
              <Stack gap="md" align="stretch">
                <Empty
                  appearance="compact"
                  mdiPath={mdiFileDocumentEditOutline}
                  description={t('projects.detail.stage.no_quote_yet')}
                  action={
                    editable ? (
                      <Button
                        type="button"
                        loading={revising}
                        disabled={busy || hasConflict}
                        leftSection={<Icon path={mdiFileDocumentEditOutline} size={0.85} aria-hidden="true" />}
                        onClick={handleReviseQuote}
                      >
                        {t('projects.detail.stage.start_quote')}
                      </Button>
                    ) : undefined
                  }
                />

                <Divider />

                {configSteps.length >= 2 ? (
                  <Stack gap="xs">
                    <Group gap="xs" wrap="wrap">
                      {configSteps.map((step, index) => (
                        <Group key={`${step.userId}-${index}`} gap={6} wrap="nowrap">
                          <Badge variant="outline" color="gray" size="sm">
                            {step.label} · {resolveUserName(metadata.users, step.userId)}
                          </Badge>
                          {index < configSteps.length - 1 && (
                            <Text size="xs" c="dimmed">
                              →
                            </Text>
                          )}
                        </Group>
                      ))}
                    </Group>
                    <Text size="xs" c="dimmed">
                      {t('projects.detail.stage.chain_preview_hint')}
                    </Text>
                  </Stack>
                ) : (
                  <Alert color="orange" variant="light" icon={<Icon path={mdiAlertCircleOutline} size={0.85} aria-hidden="true" />}>
                    <Stack gap="xs">
                      <Text size="xs">{t('projects.detail.stage.chain_not_configured')}</Text>
                      {metadata.isAdmin && (
                        <div>
                          <Button component={Link} to="/projects/settings" size="xs" variant="default">
                            {t('projects.detail.stage.go_settings')}
                          </Button>
                        </div>
                      )}
                    </Stack>
                  </Alert>
                )}
              </Stack>
            )}

            {latestQuote?.status === 'draft' && (
              <Stack gap="sm">
                <Group justify="space-between" wrap="wrap">
                  <Text size="sm" fw={600}>
                    {t('projects.detail.quote.revision_label', { rev: latestQuote.revision })}
                  </Text>
                  <Text size="md" fw={700}>
                    {formatMoney(latestQuote.total)}
                  </Text>
                </Group>
                <Text size="xs" c="dimmed">
                  {t('projects.detail.quote.lines_title')}：{latestQuote.lines.length}
                </Text>
                <Group gap="xs" wrap="wrap">
                  {editable && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy || hasConflict}
                      leftSection={<Icon path={mdiFileDocumentEditOutline} size={0.8} aria-hidden="true" />}
                      onClick={onOpenQuoteEditor}
                    >
                      {t('projects.detail.stage.continue_quote')}
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="default" onClick={onOpenQuoteTab}>
                    {t('projects.detail.stage.view_approval')}
                  </Button>
                </Group>
              </Stack>
            )}

            {latestQuote?.status === 'pending' && (
              <Stack gap="sm">
                <Group justify="space-between" wrap="wrap">
                  <Text size="sm" fw={600}>
                    {t('projects.detail.quote.revision_label', { rev: latestQuote.revision })}
                  </Text>
                  <Text size="md" fw={700}>
                    {formatMoney(latestQuote.total)}
                  </Text>
                </Group>
                {activePendingStep && (
                  <Alert color="yellow" variant="light" icon={<Icon path={mdiClockOutline} size={0.85} aria-hidden="true" />}>
                    <Text size="xs" fw={500}>
                      {t('projects.detail.quote.progress_current', {
                        current: activePendingStepIndex + 1,
                        total: latestQuote.steps.length,
                        label: activePendingStep.label,
                        user: activePendingStep.userName,
                      })}
                    </Text>
                  </Alert>
                )}
                <Stack gap={6}>
                  {latestQuote.steps.map((step, index) => (
                    <Group key={`${step.userId}-${index}`} justify="space-between" wrap="wrap" gap="xs">
                      <Text size="xs">
                        {index + 1}. {step.label} · {step.userName}
                      </Text>
                      <ApprovalStepBadge status={step.status} />
                    </Group>
                  ))}
                </Stack>
                <Group gap="xs" wrap="wrap" mt="xs">
                  {isCurrentUserApprover && (
                    <Button type="button" size="xs" onClick={() => onOpenApprovalReview(latestQuote.revision)}>
                      {t('projects.detail.stage.go_approve')}
                    </Button>
                  )}
                  <Button type="button" size="xs" variant="default" onClick={onOpenQuoteTab}>
                    {t('projects.detail.stage.view_approval')}
                  </Button>
                </Group>
              </Stack>
            )}

            {latestQuote?.status === 'rejected' && (
              <Stack gap="sm">
                <Group justify="space-between" wrap="wrap">
                  <Text size="sm" fw={600}>
                    {t('projects.detail.quote.revision_label', { rev: latestQuote.revision })}
                  </Text>
                  <Text size="md" fw={700}>
                    {formatMoney(latestQuote.total)}
                  </Text>
                </Group>
                {(() => {
                  const rejectedIdx = latestQuote.steps.findIndex((s) => s.status === 'rejected')
                  const rejectedStep = rejectedIdx >= 0 ? latestQuote.steps[rejectedIdx] : undefined
                  return rejectedStep ? (
                    <Alert
                      color="red"
                      variant="light"
                      title={t('projects.detail.quote.rejected_banner_title', { step: rejectedIdx + 1 })}
                    >
                      <Text size="xs">
                        {rejectedStep.userName}：{rejectedStep.opinion}
                      </Text>
                    </Alert>
                  ) : null
                })()}
                <Group gap="xs" wrap="wrap">
                  {editable && (
                    <Button
                      type="button"
                      size="sm"
                      loading={revising}
                      disabled={busy || hasConflict}
                      onClick={handleReviseQuote}
                    >
                      {t('projects.detail.stage.revise_after_reject')}
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="default" onClick={onOpenQuoteTab}>
                    {t('projects.detail.stage.view_approval')}
                  </Button>
                </Group>
              </Stack>
            )}

            {latestQuote?.status === 'approved' && (
              <Stack gap="sm">
                <Group justify="space-between" wrap="wrap">
                  <Text size="sm" fw={600}>
                    {t('projects.detail.quote.revision_label', { rev: latestQuote.revision })}
                  </Text>
                  <Text size="md" fw={700}>
                    {formatMoney(latestQuote.total)}
                  </Text>
                </Group>
                <Stack gap={6}>
                  {latestQuote.steps.map((step, index) => (
                    <Group key={`${step.userId}-${index}`} justify="space-between" wrap="wrap" gap="xs">
                      <Text size="xs">
                        {index + 1}. {step.label} · {step.userName}
                      </Text>
                      <Group gap={6} wrap="nowrap">
                        <ApprovalStepBadge status={step.status} />
                        <Text size="xs" c="dimmed" ff="monospace">
                          {formatDateTime(step.decidedAt)}
                        </Text>
                      </Group>
                    </Group>
                  ))}
                </Stack>
                <Group justify="space-between" align="center" wrap="wrap" gap="xs" mt="xs">
                  <Button type="button" size="xs" variant="subtle" onClick={onOpenQuoteTab}>
                    {t('projects.detail.stage.view_approval')}
                  </Button>
                  {editable && (
                    <Button
                      type="button"
                      size="xs"
                      variant="default"
                      disabled={busy || hasConflict}
                      onClick={() => setConfirmReviseOpen(true)}
                    >
                      {t('projects.detail.stage.revise_approved')}
                    </Button>
                  )}
                </Group>
                {editable && (
                  <Text size="xs" c="dimmed">
                    {t('projects.detail.stage.revise_approved_warning')}
                  </Text>
                )}
              </Stack>
            )}
          </Stack>
        </div>

        {/* Completion Readiness Gate Banner */}
        <Alert
          color={project.canComplete && !dirty ? 'teal' : 'gray'}
          variant="light"
          icon={
            <Icon
              path={project.canComplete && !dirty ? mdiCheckCircleOutline : mdiInformationOutline}
              size={0.95}
              aria-hidden="true"
            />
          }
          title={
            project.canComplete && !dirty
              ? t('projects.detail.stage.gate_ready_title')
              : t('projects.detail.stage.completion_gate_title')
          }
        >
          <Group justify="space-between" align="center" wrap="wrap" gap="md">
            <Group gap="lg" wrap="wrap">
              <Group gap={6} wrap="nowrap">
                <Icon
                  path={stagesComplete ? mdiCheckCircleOutline : mdiClockOutline}
                  size={0.8}
                  color={stagesComplete ? 'var(--mantine-color-teal-6)' : 'var(--mantine-color-dimmed)'}
                  aria-hidden="true"
                />
                <Text size="sm">{t('projects.detail.stage.gate_stages')}</Text>
              </Group>
              <Group gap={6} wrap="nowrap">
                <Icon
                  path={quoteApproved ? mdiCheckCircleOutline : mdiClockOutline}
                  size={0.8}
                  color={quoteApproved ? 'var(--mantine-color-teal-6)' : 'var(--mantine-color-dimmed)'}
                  aria-hidden="true"
                />
                <Text size="sm">{t('projects.detail.stage.gate_quote')}</Text>
              </Group>
            </Group>
            <Text size="xs" c="dimmed">
              {dirty
                ? t('projects.detail.stage.unsaved_advance_hint')
                : project.canComplete
                  ? t('projects.detail.stage.gate_ready_hint')
                  : t('projects.detail.stage.gate_not_ready_hint')}
            </Text>
          </Group>
        </Alert>

        {editable && (
          <Group justify="space-between" align="center" wrap="wrap" className={classes.actionBar}>
            <Text size="sm" c="dimmed">
              {dirty
                ? t('projects.detail.stage.unsaved_advance_hint')
                : project.canComplete
                  ? t('projects.detail.stage.gate_ready_title')
                  : t('projects.detail.stage.gate_not_ready_hint')}
            </Text>
            <Button
              type="button"
              disabled={!project.canComplete || dirty || busy || hasConflict}
              onClick={onOpenCompleteForm}
            >
              {t('projects.detail.stage.enter_complete')}
            </Button>
          </Group>
        )}

        <DraggableModal
          appearance="compact"
          opened={confirmReviseOpen}
          onClose={() => {
            if (!revising) setConfirmReviseOpen(false)
          }}
          title={t('projects.detail.quote.revise_confirm_title')}
          size="md"
          busy={revising}
          closeOnClickOutside={!revising}
          closeOnEscape={!revising}
          withCloseButton={!revising}
        >
          <Stack gap="md">
            <Text size="sm">
              {t('projects.detail.quote.revise_confirm_body', { next: (latestQuote?.revision ?? 0) + 1 })}
            </Text>
            <FormActions
              onCancel={() => setConfirmReviseOpen(false)}
              cancelLabel={t('projects.common.cancel')}
              cancelDisabled={revising}
              submitLabel={t('projects.detail.quote.revise_quote')}
              submitColor="orange"
              saving={revising}
              onSubmitClick={handleReviseQuote}
            />
          </Stack>
        </DraggableModal>
      </Stack>
    )
  }

  // Stages 1 to 4 Workspace (Images 05, 06, 07, 08)
  const doneTasks = draft.completedTasks.length
  const totalTasks = stageDef.tasks.length
  const prevStageDef = project.stage > 1 ? metadata.stages.find((s) => s.number === project.stage - 1) : undefined

  return (
    <Stack gap="md">
      {!canWrite && (
        <Alert color="gray" variant="light" icon={<Icon path={mdiInformationOutline} size={0.85} />}>
          <Text size="sm">{t('projects.common.readonly_notice')}</Text>
        </Alert>
      )}

      {conflictMsg && (
        <ConflictAlert message={conflictMsg} onRefresh={handleExplicitRefresh} refreshing={refreshing} />
      )}
      {errorMsg && (
        <Alert color="red" role="alert">
          {errorMsg}
        </Alert>
      )}

      <div className={classes.twoCol} aria-busy={busy}>
        {/* Left: Stage Info & Fields */}
        <Stack gap="md" className={classes.panel} inert={busy || undefined}>
          <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
            <Stack gap={2}>
              <Title order={4}>{stageDef.name}</Title>
              <Text size="xs" c="dimmed">
                {t(
                  project.stage === 1
                    ? 'projects.detail.stage.stage1_subtitle'
                    : 'projects.detail.stage.stage_fields_subtitle'
                )}
              </Text>
            </Stack>
            {project.stage === 1 && editable && (
              <Button type="button" size="xs" variant="subtle" onClick={onOpenBasicTab}>
                {t('projects.detail.stage.stage1_edit_basic')}
              </Button>
            )}
          </Group>

          {project.stage === 1 ? (
            <dl className={classes.kvList}>
              <dt>{t('projects.create.requirement')}</dt>
              <dd className={classes.preserveLines}>{project.content.requirement}</dd>
              <dt>{t('projects.create.expected_date')}</dt>
              <dd>{project.expectedDate}</dd>
              <dt>{t('projects.create.budget')}</dt>
              <dd className={classes.preserveLines}>{project.content.budget}</dd>
              <dt>{t('projects.create.owner')}</dt>
              <dd>{project.ownerName}</dd>
            </dl>
          ) : (
            <Stack gap="sm">
              {stageDef.fields.map((field) =>
                shortTextFields.has(field) ? (
                  <TextInput
                    key={field}
                    label={field}
                    required
                    maxLength={4000}
                    disabled={!editable}
                    value={draft.fields[field] ?? ''}
                    onChange={(event) => {
                      const value = event.currentTarget.value
                      setDraft((prev) => ({ ...prev, fields: { ...prev.fields, [field]: value } }))
                    }}
                  />
                ) : (
                  <Textarea
                    key={field}
                    label={field}
                    required
                    maxLength={4000}
                    autosize
                    minRows={3}
                    disabled={!editable}
                    value={draft.fields[field] ?? ''}
                    onChange={(event) => {
                      const value = event.currentTarget.value
                      setDraft((prev) => ({ ...prev, fields: { ...prev.fields, [field]: value } }))
                    }}
                  />
                )
              )}
            </Stack>
          )}

          <Divider />

          <Stack gap="xs">
            <Text size="sm" fw={600}>
              {t('projects.detail.stage.recent_records')}
            </Text>
            {recentEvents.length > 0 ? (
              recentEvents.map((evt, index) => (
                <Group key={`${evt.time}-${index}`} gap="sm" wrap="wrap" className={classes.inlineEventRow}>
                  <Text size="xs" ff="monospace" c="dimmed">
                    {formatDateTime(evt.time)}
                  </Text>
                  <Text size="xs" fw={600}>
                    {evt.userName}
                  </Text>
                  <Text size="xs">{evt.description}</Text>
                </Group>
              ))
            ) : (
              <Text size="xs" c="dimmed">
                {t('projects.detail.stage.no_records')}
              </Text>
            )}
          </Stack>
        </Stack>

        {/* Right: Checklist + Previous Stage Quick Link */}
        <Stack gap="md">
          <Stack gap="md" className={classes.panel} inert={busy || undefined}>
            <Group justify="space-between" align="center">
              <Title order={4}>{t('projects.detail.stage.checklist_title')}</Title>
              <Badge color={doneTasks === totalTasks ? 'teal' : 'gray'} variant="light">
                {t('projects.detail.stage.checklist_progress', { done: doneTasks, total: totalTasks })}
              </Badge>
            </Group>

            <Stack gap="xs">
              {stageDef.tasks.map((task) => (
                <Checkbox
                  key={task}
                  label={task}
                  disabled={!editable}
                  checked={draft.completedTasks.includes(task)}
                  onChange={(event) => toggleTask(task, event.currentTarget.checked)}
                />
              ))}
            </Stack>

            {doneTasks === totalTasks && (
              <Alert color="teal" variant="light" icon={<Icon path={mdiCheckCircleOutline} size={0.85} aria-hidden="true" />}>
                <Text size="xs">{t('projects.detail.stage.all_done')}</Text>
              </Alert>
            )}
          </Stack>

          {prevStageDef && (
            <Stack gap="xs" className={classes.panel}>
              <Text size="sm" fw={600}>
                {t('projects.detail.stage.previous_stage')}
              </Text>
              <Group justify="space-between" align="center" wrap="wrap">
                <Group gap={6}>
                  <Icon path={mdiCheckCircleOutline} size={0.8} color="var(--mantine-color-teal-6)" aria-hidden="true" />
                  <Text size="sm">{prevStageDef.name}</Text>
                </Group>
                <Button
                  type="button"
                  size="xs"
                  variant="subtle"
                  onClick={() => onSelectStage(prevStageDef.number)}
                >
                  {t('projects.detail.stage.view_record')}
                </Button>
              </Group>
            </Stack>
          )}
        </Stack>
      </div>

      {editable && (
        <Group justify="space-between" align="center" wrap="wrap" gap="sm" className={classes.actionBar}>
          <Group gap={6} wrap="nowrap">
            <Icon
              path={!dirty && project.stageReady ? mdiCheckCircleOutline : mdiAlertCircleOutline}
              size={0.85}
              color={!dirty && project.stageReady ? 'var(--mantine-color-teal-6)' : 'var(--mantine-color-orange-6)'}
              aria-hidden="true"
            />
            <Text size="sm" c="dimmed">
              {dirty
                ? t('projects.detail.stage.unsaved_advance_hint')
                : project.stageReady
                  ? t('projects.detail.stage.ready_to_advance')
                  : t('projects.detail.stage.incomplete_hint')}
            </Text>
          </Group>

          <Group gap="xs" wrap="nowrap">
            <Button
              type="button"
              variant="default"
              loading={saving}
              disabled={busy || hasConflict}
              onClick={handleSaveStage}
            >
              {t('projects.common.save')}
            </Button>
            {nextStageDef && (
              <Button
                type="button"
                loading={advancing}
                disabled={busy || hasConflict || dirty || !project.stageReady}
                rightSection={<Icon path={mdiArrowRight} size={0.8} aria-hidden="true" />}
                onClick={handleAdvanceStage}
              >
                {t('projects.detail.stage.advance', { next: nextStageDef.name })}
              </Button>
            )}
          </Group>
        </Group>
      )}
    </Stack>
  )
}

export function HistoricalStageCard({
  project,
  stageDef,
}: {
  project: ProjectDetail
  stageDef: StageDefinition
}) {
  const { t } = useTranslation()
  const saved = project.content.stages[String(stageDef.number)]

  return (
    <Stack gap="md" className={classes.panel}>
      <Group justify="space-between" align="center" wrap="wrap">
        <Group gap="xs">
          <Badge color="gray" variant="light">
            {stageDef.number}
          </Badge>
          <Title order={4}>{stageDef.name}</Title>
        </Group>
        <Badge color="teal" variant="outline">
          {t('projects.detail.stage.checklist_progress', {
            done: saved?.completedTasks.length ?? 0,
            total: stageDef.tasks.length,
          })}
        </Badge>
      </Group>

      {stageDef.number === 1 ? (
        <dl className={classes.kvList}>
          <dt>{t('projects.create.requirement')}</dt>
          <dd className={classes.preserveLines}>{project.content.requirement}</dd>
          <dt>{t('projects.create.budget')}</dt>
          <dd className={classes.preserveLines}>{project.content.budget}</dd>
          <dt>{t('projects.create.expected_date')}</dt>
          <dd>{project.expectedDate}</dd>
        </dl>
      ) : stageDef.fields.length > 0 ? (
        <dl className={classes.kvList}>
          {stageDef.fields.map((field) => (
            <div key={field} style={{ display: 'contents' }}>
              <dt>{field}</dt>
              <dd className={classes.preserveLines}>
                {saved?.fields?.[field]?.trim() || t('projects.detail.stage.stage_history_empty')}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      <Divider />

      <Group gap="md" wrap="wrap">
        {stageDef.tasks.map((task) => {
          const checked = saved?.completedTasks.includes(task) ?? false
          return (
            <Group key={task} gap={6} wrap="nowrap">
              <Icon
                path={checked ? mdiCheckCircleOutline : mdiClockOutline}
                size={0.75}
                color={checked ? 'var(--mantine-color-teal-6)' : 'var(--mantine-color-dimmed)'}
                aria-hidden="true"
              />
              <Text size="sm">{task}</Text>
            </Group>
          )
        })}
      </Group>
    </Stack>
  )
}
