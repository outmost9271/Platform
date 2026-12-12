import {
  Alert,
  Badge,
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
import useSWR from 'swr'
import { RetryNotice } from '@Components/ui/RetryNotice'
import classes from '@Styles/Projects.module.css'
import { focusQuoteError } from './focusQuoteError'
import { ApprovalStepBadge, ConflictAlert, QuoteStatusBadge } from './ProjectBadges'
import { QuoteLinesReadonlyTable } from './ProjectQuoteSection'
import {
  createConflictReload,
  formatDateTime,
  getApiErrorMessage,
  isConflictError,
  isNotFoundError,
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
  onDecided,
}: {
  projectId: string
  revision: number | null
  metadata: ProjectMetadata
  backLabel: string
  onBack: () => void
  onDecided?: (updated: ProjectDetail) => void
}) {
  const { t } = useTranslation()
  const url = `${projectsBaseUrl}/${projectId}`
  const { data: project, error, isLoading, isValidating, mutate } = useSWR(url, loadProjectsData<ProjectDetail>, {
    refreshInterval: 0,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
  })

  if (isLoading && !project) {
    return (
      <Stack gap="sm" aria-busy="true" role="status">
        <Skeleton height={36} width="40%" />
        <Skeleton height={220} />
      </Stack>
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
      key={`${project.id}-${revision}`}
      project={project}
      revision={revision}
      metadata={metadata}
      backLabel={backLabel}
      onBack={onBack}
      onReload={createConflictReload(url, project, mutate)}
      onUpdated={(updated) => {
        void mutate(updated, { revalidate: false })
        onDecided?.(updated)
      }}
    />
  )
}

function ApprovalReviewContent({
  project,
  revision,
  metadata,
  backLabel,
  onBack,
  onReload,
  onUpdated,
}: {
  project: ProjectDetail
  revision: number | null
  metadata: ProjectMetadata
  backLabel: string
  onBack: () => void
  onReload: (baseVersion: number) => Promise<ProjectDetail | undefined>
  onUpdated: (updated: ProjectDetail) => void
}) {
  const { t } = useTranslation()
  const [baseVersion, setBaseVersion] = useState<number>(project.version)
  const { state } = useLocation()
  const [opinion, setOpinion] = useState('')
  const decisionRef = useRef<HTMLDivElement>(null)
  const [missingReason, setMissingReason] = useState(false)
  const [submittingAction, setSubmittingAction] = useState<'approve' | 'reject' | null>(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [serverConflictMsg, setServerConflictMsg] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const hasVersionDrift = project.version !== baseVersion
  const conflictMsg = serverConflictMsg || (hasVersionDrift ? t('projects.common.conflict_hint') : '')
  const hasConflict = Boolean(conflictMsg)

  const handleExplicitRefresh = async () => {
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
    if (!canDecide || submittingAction || hasConflict) return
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
      setBaseVersion(updated.version)
      setOpinion('')
      notifications.show({
        message: t(approve ? 'projects.approvals.review.approved_success' : 'projects.approvals.review.rejected_success'),
        color: approve ? 'teal' : 'orange',
      })
      onUpdated(updated)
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
    <Stack gap="md">
      <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
        <Stack gap={4}>
          <Group gap="xs" align="center" wrap="wrap">
            <Title order={2}>{project.name}</Title>
            {canDecide ? (
              <Badge color="yellow" variant="light">
                {t('projects.approvals.badge_mine')}
              </Badge>
            ) : (
              <QuoteStatusBadge status={targetQuote.status} />
            )}
          </Group>
          <Group gap="xs" wrap="wrap">
            <Text size="sm" ff="monospace" c="dimmed">
              {project.code}-R{targetQuote.revision}
            </Text>
            {pendingStepIdx >= 0 && (
              <>
                <Text size="sm" c="dimmed">
                  ·
                </Text>
                <Text size="sm" c="dimmed">
                  {t('projects.approvals.review.step_indicator', {
                    current: pendingStepIdx + 1,
                    total: targetQuote.steps.length,
                  })}
                </Text>
              </>
            )}
            <Text size="sm" c="dimmed">
              ·
            </Text>
            <Text size="sm" c="dimmed">
              {t('projects.detail.quote.submitter')}：
              {resolveUserName(metadata.users, targetQuote.submittedBy, project.ownerName)}
            </Text>
            <Text size="sm" c="dimmed">
              ·
            </Text>
            <Text size="sm" c="dimmed">
              {t('projects.detail.quote.snapshot_customer')}：{targetQuote.customerName || project.customerName}
            </Text>
          </Group>
        </Stack>

        <Group gap="xs" wrap="wrap">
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

      <Divider />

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
                    {isMinePending ? (
                      <Badge color="yellow" variant="light">
                        {t('projects.approvals.badge_mine')}
                      </Badge>
                    ) : (
                      <ApprovalStepBadge status={step.status} />
                    )}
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
        <Stack ref={decisionRef} gap="md" className={classes.panel} aria-busy={Boolean(submittingAction)}>
          <Title order={4}>{t('projects.approvals.review.opinion_title')}</Title>
          <Textarea
            aria-label={t('projects.approvals.review.opinion_title')}
            placeholder={t('projects.approvals.review.opinion_placeholder')}
            maxLength={2000}
            autosize
            minRows={3}
            disabled={Boolean(submittingAction)}
            value={opinion}
            error={missingReason ? t('projects.approvals.review.reject_opinion_required') : lengthError}
            onChange={(e) => {
              setOpinion(e.currentTarget.value)
              if (e.currentTarget.value.trim()) setMissingReason(false)
            }}
          />
          <Group gap={6} c="dimmed">
            <Icon path={mdiInformationOutline} size={0.8} aria-hidden="true" />
            <Text size="xs">
              {isFinalStep
                ? t('projects.approvals.review.final_step_hint')
                : t('projects.approvals.review.next_step_hint', {
                    label: nextStep?.label ?? '',
                    user: nextStep?.userName ?? '',
                  })}
            </Text>
          </Group>
          <Group justify="space-between" align="center" wrap="wrap" gap="sm">
            <Button type="button" variant="default" disabled={Boolean(submittingAction)} onClick={onBack}>
              {backLabel}
            </Button>
            <Group gap="xs" wrap="nowrap">
              <Button
                type="button"
                color="red"
                variant="outline"
                loading={submittingAction === 'reject'}
                disabled={Boolean(submittingAction) || hasConflict}
                onClick={() => submitDecision(false)}
              >
                {t('projects.approvals.review.reject')}
              </Button>
              <Button
                type="button"
                loading={submittingAction === 'approve'}
                disabled={Boolean(submittingAction) || hasConflict}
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
