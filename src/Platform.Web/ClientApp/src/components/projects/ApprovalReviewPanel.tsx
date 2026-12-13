import {
  Alert,
  Button,
  Divider,
  Group,
  Skeleton,
  Stack,
  Text,
  Textarea,
  Title,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import {
  mdiArrowLeft,
  mdiCheckCircleOutline,
  mdiClockOutline,
  mdiCloseCircleOutline,
  mdiInformationOutline,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import useSWR, { type KeyedMutator } from 'swr'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RetryNotice } from '@Components/ui/RetryNotice'
import classes from '@Styles/Projects.module.css'
import { focusQuoteError } from './focusQuoteError'
import {
  ApprovalStepBadge,
  ConflictAlert,
  PendingApprovalBadge,
  ProjectCodeBadge,
  QuoteStatusBadge,
} from './ProjectBadges'
import { QuoteLinesReadonlyTable } from './ProjectQuoteSection'
import rows from './ProjectRows.module.css'
import { useProjectSession } from './useProjectSession'
import {
  createConflictReload,
  formatDateTime,
  getApiErrorMessage,
  isConflictError,
  isNotFoundError,
  isProjectUnavailable,
  loadProjectsData,
  type ProjectDetail,
  type ProjectMetadata,
  projectsBaseUrl,
  resolveUserName,
  writeProjects,
} from './projectApi'

export function ApprovalReviewPanel({
  projectId,
  revision,
  metadata,
  backLabel,
  onBack,
}: {
  projectId: string
  revision: number | null
  metadata: ProjectMetadata
  backLabel: string
  onBack: () => void
}) {
  const { t } = useTranslation()
  const url = `${projectsBaseUrl}/${projectId}`
  const { data, error, isValidating, mutate } = useSWR(url, loadProjectsData<ProjectDetail>, {
    keepPreviousData: false,
    refreshInterval: 0,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
  })

  const project = isProjectUnavailable(error) ? undefined : data
  if (!project && !error) {
    return (
      <PendingRegion minHeight={220}>
        <Stack gap="sm" role="status" aria-label={t('projects.common.loading')}>
          <Skeleton height={36} width="40%" />
          <Skeleton height={18} width="65%" />
          <Skeleton height={32} />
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
              <Button type="button" size="xs" variant="default" onClick={onBack}>
                {backLabel}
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
          <Button type="button" size="xs" variant="default" onClick={onBack}>
            {backLabel}
          </Button>
        </div>
      </Stack>
    )
  }

  if (!project) return null

  return (
    <ApprovalReviewContent
      key={`${metadata.userId}-${project.id}-${revision}`}
      project={project}
      readFailed={Boolean(error)}
      revision={revision}
      metadata={metadata}
      backLabel={backLabel}
      onBack={onBack}
      url={url}
      mutate={mutate}
    />
  )
}

function ApprovalReviewContent({
  project,
  revision,
  metadata,
  backLabel,
  onBack,
  url,
  mutate,
  readFailed,
}: {
  project: ProjectDetail
  revision: number | null
  metadata: ProjectMetadata
  backLabel: string
  onBack: () => void
  url: string
  mutate: KeyedMutator<ProjectDetail>
  readFailed: boolean
}) {
  const { t } = useTranslation()
  const { bind, isCurrent } = useProjectSession(metadata.userId, url)
  const onReload = createConflictReload(url, project, mutate, isCurrent)
  const [baseVersion, setBaseVersion] = useState<number>(project.version)
  const { state } = useLocation()
  const [opinion, setOpinion] = useState('')
  const decisionRef = useRef<HTMLDivElement>(null)
  const [missingReason, setMissingReason] = useState(false)
  const [submittingAction, setSubmittingAction] = useState<'approve' | 'reject' | null>(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [serverConflictMsg, setServerConflictMsg] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const busy = Boolean(submittingAction) || refreshing
  const hasVersionDrift = project.version !== baseVersion
  const conflictMsg = serverConflictMsg || (hasVersionDrift ? t('projects.common.conflict_hint') : '')
  const hasConflict = Boolean(conflictMsg)

  const handleExplicitRefresh = async () => {
    if (busy) return
    setRefreshing(true)
    try {
      const latest = await onReload(baseVersion)
      if (latest) {
        setBaseVersion(latest.version)
        setOpinion('')
        setMissingReason(false)
        setServerConflictMsg('')
        setErrorMsg('')
      } else {
        setErrorMsg(t('projects.common.reload_error'))
      }
    } finally {
      setRefreshing(false)
    }
  }

  const latestQuote = project.content.quotes.at(-1)
  const targetQuote = revision === null ? latestQuote : project.content.quotes.find((q) => q.revision === revision)

  if (!targetQuote) {
    return (
      <Alert color="orange" role="alert">
        <Stack gap="xs">
          <Text size="sm">{t('projects.common.not_found')}</Text>
          <div>
            <Button type="button" size="xs" variant="default" onClick={onBack}>
              {backLabel}
            </Button>
          </div>
        </Stack>
      </Alert>
    )
  }

  const pendingStepIdx =
    targetQuote.status === 'pending' ? targetQuote.steps.findIndex((s) => s.status === 'pending') : -1
  const pendingStep = pendingStepIdx >= 0 ? targetQuote.steps[pendingStepIdx] : undefined
  const isLatestQuote = targetQuote.revision === latestQuote?.revision
  // Strictly enforce designated current-level approver boundary (admins cannot approve for others).
  const canDecide = Boolean(
    metadata.canApprove &&
      project.stage === 5 &&
      isLatestQuote &&
      targetQuote.status === 'pending' &&
      pendingStepIdx >= 0 &&
      pendingStep?.userId === metadata.userId
  )
  const nextStep = pendingStepIdx >= 0 ? targetQuote.steps[pendingStepIdx + 1] : undefined
  const isFinalStep = pendingStepIdx >= 0 && pendingStepIdx === targetQuote.steps.length - 1

  const trimmedOpinion = opinion.trim()
  const lengthError = trimmedOpinion.length > 2000 ? t('projects.common.max_length', { max: 2000 }) : undefined

  const submitDecision = async (approve: boolean) => {
    if (!canDecide || busy || hasConflict) return
    const needsReason = !approve && !trimmedOpinion
    setMissingReason(needsReason)
    setErrorMsg('')
    if (needsReason || lengthError) {
      focusQuoteError(decisionRef.current)
      return
    }
    setSubmittingAction(approve ? 'approve' : 'reject')
    setServerConflictMsg('')
    try {
      const updated = await writeProjects<ProjectDetail>(
        `/${project.id}/quote/decision`,
        {
          version: baseVersion,
          revision: targetQuote.revision,
          step: pendingStepIdx,
          approve,
          opinion: trimmedOpinion,
        },
        metadata.requestToken,
        'post'
      )
      if (!isCurrent(updated.version)) return
      setBaseVersion(updated.version)
      setOpinion('')
      notifications.show({
        message: t(approve ? 'projects.approvals.review.approved_success' : 'projects.approvals.review.rejected_success'),
        color: approve ? 'teal' : 'orange',
      })
      void mutate(updated, { revalidate: false })
    } catch (err) {
      if (isConflictError(err)) {
        setServerConflictMsg(getApiErrorMessage(err, t('projects.common.conflict_hint')))
      } else {
        setErrorMsg(getApiErrorMessage(err, t('projects.common.load_error')))
      }
    } finally {
      setSubmittingAction(null)
    }
  }

  return (
    <Stack ref={bind} gap="md">
      <Stack gap={4} className={rows.header}>
        <Group justify="space-between" gap="sm">
          <Group gap="xs" miw={0}>
            <Title order={2}>{project.name}</Title>
            {canDecide ? <PendingApprovalBadge /> : <QuoteStatusBadge status={targetQuote.status} />}
          </Group>
          <Group gap="xs">
            <Button component={Link} to={`/projects/${project.id}`} state={state} size="xs" variant="subtle">
              {t('projects.detail.title')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="default"
              leftSection={<Icon path={mdiArrowLeft} size={0.75} aria-hidden="true" />}
              onClick={onBack}
            >
              {backLabel}
            </Button>
          </Group>
        </Group>
        <Group gap="md">
          <ProjectCodeBadge code={`${project.code}-R${targetQuote.revision}`} />
          {pendingStepIdx >= 0 && (
            <Text size="sm" c="dimmed">
              {t('projects.approvals.review.step_indicator', {
                current: pendingStepIdx + 1,
                total: targetQuote.steps.length,
              })}
            </Text>
          )}
          <Text size="sm" c="dimmed">
            {t('projects.detail.quote.submitter')}：
            {resolveUserName(metadata.users, targetQuote.submittedBy, project.ownerName)}
          </Text>
          <Text size="sm" c="dimmed">
            {t('projects.detail.quote.snapshot_customer')}：{targetQuote.customerName || project.customerName}
          </Text>
        </Group>
      </Stack>

      <Divider />

      {readFailed && <Alert color="red" role="alert">{t('projects.common.load_error')}</Alert>}
      {conflictMsg && (
        <ConflictAlert message={conflictMsg} onRefresh={handleExplicitRefresh} refreshing={refreshing} />
      )}
      {errorMsg && (
        <Alert color="red" role="alert">
          {errorMsg}
        </Alert>
      )}

      <div className={classes.twoCol}>
        {/* Left: Submitted Quote Snapshot (NO attachments) */}
        <Stack gap="md" className={classes.panel}>
          <Group justify="space-between" align="center" wrap="wrap">
            <Title order={4}>{t('projects.approvals.review.quote_card')}</Title>
            <Text size="xs" ff="monospace" c="dimmed">
              {t('projects.detail.quote.submitted_at')}：{formatDateTime(targetQuote.submittedAt)}
            </Text>
          </Group>

          <QuoteLinesReadonlyTable lines={targetQuote.lines} total={targetQuote.total} />

          <Divider />

          <Stack gap={4}>
            <Text size="sm" fw={600}>
              {t('projects.detail.quote.note')}
            </Text>
            <Text size="sm" c={targetQuote.note ? undefined : 'dimmed'} className={classes.preserveLines}>
              {targetQuote.note || t('projects.detail.quote.no_note')}
            </Text>
          </Stack>
        </Stack>

        {/* Right: Approval Chain Timeline */}
        <Stack gap="md" className={classes.panel}>
          <Title order={4}>{t('projects.detail.quote.flow_title')}</Title>
          <Stack gap="sm" className={classes.timeline}>
            {targetQuote.steps.map((step, index) => {
              const isMinePending =
                step.status === 'pending' && index === pendingStepIdx && step.userId === metadata.userId
              return (
                <div
                  key={`${step.userId}-${index}`}
                  className={classes.timelineItem}
                  data-status={step.status}
                  data-active={isMinePending || undefined}
                >
                  <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                    <Group gap={6} wrap="nowrap">
                      <Icon
                        aria-hidden="true"
                        path={
                          step.status === 'approved'
                            ? mdiCheckCircleOutline
                            : step.status === 'rejected'
                              ? mdiCloseCircleOutline
                              : mdiClockOutline
                        }
                        size={0.85}
                        color={
                          step.status === 'approved'
                            ? 'var(--mantine-color-teal-6)'
                            : step.status === 'rejected'
                              ? 'var(--mantine-color-red-6)'
                              : step.status === 'pending'
                                ? 'var(--mantine-color-yellow-7)'
                                : 'var(--mantine-color-dimmed)'
                        }
                      />
                      <Text size="sm" fw={600}>
                        {t('projects.detail.quote.step_heading', {
                          num: index + 1,
                          label: step.label,
                          user: step.userName,
                        })}
                      </Text>
                    </Group>
                    {isMinePending ? <PendingApprovalBadge /> : <ApprovalStepBadge status={step.status} />}
                  </Group>
                  {step.opinion && (
                    <Text size="xs" mt={4} className={classes.preserveLines}>
                      {t('projects.detail.quote.step_opinion', { opinion: step.opinion })}
                    </Text>
                  )}
                  {step.decidedAt && (
                    <Text size="xs" c="dimmed" ff="monospace" mt={2}>
                      {formatDateTime(step.decidedAt)}
                    </Text>
                  )}
                </div>
              )
            })}
          </Stack>
        </Stack>
      </div>

      {/* Decision Section: ONLY rendered for the designated pending approver */}
      {canDecide ? (
        <Stack ref={decisionRef} gap="md" className={classes.panel} aria-busy={busy}>
          <Title order={4}>{t('projects.approvals.review.opinion_title')}</Title>
          <Textarea
            aria-label={t('projects.approvals.review.opinion_title')}
            placeholder={t('projects.approvals.review.opinion_placeholder')}
            maxLength={2000}
            autosize
            minRows={3}
            disabled={busy}
            value={opinion}
            error={missingReason ? t('projects.approvals.review.reject_opinion_required') : lengthError}
            onChange={(e) => {
              setOpinion(e.currentTarget.value)
              if (e.currentTarget.value.trim()) setMissingReason(false)
            }}
          />
          <Text size="xs" c="dimmed" className={rows.hint}>
            <Icon path={mdiInformationOutline} size="1lh" aria-hidden="true" />
            {isFinalStep
              ? t('projects.approvals.review.final_step_hint')
              : t('projects.approvals.review.next_step_hint', {
                  label: nextStep?.label ?? '',
                  user: nextStep?.userName ?? '',
                })}
          </Text>
          <Group justify="space-between" align="center" wrap="wrap" gap="sm">
            <Button type="button" variant="default" disabled={busy} onClick={onBack}>
              {backLabel}
            </Button>
            <Group gap="xs" wrap="nowrap">
              <Button
                type="button"
                color="red"
                variant="outline"
                loading={submittingAction === 'reject'}
                disabled={busy || hasConflict}
                onClick={() => submitDecision(false)}
              >
                {t('projects.approvals.review.reject')}
              </Button>
              <Button
                type="button"
                loading={submittingAction === 'approve'}
                disabled={busy || hasConflict}
                onClick={() => submitDecision(true)}
              >
                {t(isFinalStep ? 'projects.approvals.review.approve_final' : 'projects.approvals.review.approve_next')}
              </Button>
            </Group>
          </Group>
        </Stack>
      ) : (
        <Alert color="gray" variant="light" icon={<Icon path={mdiInformationOutline} size={0.85} aria-hidden="true" />}>
          <Text size="sm">{t('projects.approvals.review.readonly_reason')}</Text>
        </Alert>
      )}
    </Stack>
  )
}
