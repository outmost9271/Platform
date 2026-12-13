import {
  Alert,
  Badge,
  Button,
  Divider,
  Group,
  NumberInput,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import {
  mdiAlertCircleOutline,
  mdiArrowLeft,
  mdiCheckCircleOutline,
  mdiClockOutline,
  mdiCloseCircleOutline,
  mdiFileDocumentEditOutline,
  mdiInformationOutline,
  mdiPlus,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { RowAction } from '@Components/ui/RowAction'
import adminTable from '@Styles/AdminListTable.module.css'
import classes from '@Styles/Projects.module.css'
import responsive from '@Styles/ResponsiveTable.module.css'
import type { ApprovalChain } from './approvalChain'
import { ApprovalChainNotice } from './ApprovalChainNotice'
import { focusQuoteError } from './focusQuoteError'
import { ApprovalStepBadge, ConflictAlert, ProjectCodeBadge, QuoteStatusBadge } from './ProjectBadges'
import { useProjectDraftStatus } from './ProjectDraftGuard'
import {
  computeQuoteLineAmount,
  computeQuoteTotal,
  formatDateTime,
  formatMoney,
  getApiErrorMessage,
  hasAtMostDecimals,
  isConflictError,
  type ProjectDetail,
  type ProjectMetadata,
  type ProjectQuote,
  type QuoteLine,
  resolveUserName,
  writeProjects,
} from './projectApi'

interface EditableLine {
  id: string
  name: string
  specification: string
  quantity: number | string
  unit: string
  unitPrice: number | string
}

let lineSeq = 1
const makeEmptyLine = (): EditableLine => ({
  id: `line-${lineSeq++}`,
  name: '',
  specification: '',
  quantity: 1,
  unit: '项',
  unitPrice: '',
})

const toEditableLines = (lines: readonly QuoteLine[]): EditableLine[] =>
  lines.length > 0
    ? lines.map((line) => ({
        id: `line-${lineSeq++}`,
        name: line.name,
        specification: line.specification,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unitPrice,
      }))
    : [makeEmptyLine()]

// Number('') is zero, which is a valid price only when entered explicitly.
const toNumeric = (value: number | string): number => {
  if (typeof value === 'number') return value
  return value.trim() ? Number(value) : Number.NaN
}

function normalizeLines(lines: readonly EditableLine[]): QuoteLine[] {
  return lines.map((line) => ({
    name: line.name.trim(),
    specification: line.specification,
    quantity: toNumeric(line.quantity),
    unit: line.unit.trim(),
    unitPrice: toNumeric(line.unitPrice),
  }))
}

export function ProjectQuoteSection({
  project,
  metadata,
  latestVersion,
  approvalChain,
  canWrite,
  editing,
  selectedRevision,
  onSelectRevision,
  onToggleEditing,
  onProjectUpdated,
  onReloadProject,
  onOpenApprovalReview,
  onBackToStage,
}: {
  project: ProjectDetail
  metadata: ProjectMetadata
  latestVersion: number
  approvalChain: ApprovalChain
  canWrite: boolean
  editing: boolean
  selectedRevision: number | null
  onSelectRevision: (revision: number) => void
  onToggleEditing: (editing: boolean, revision?: number) => void
  onProjectUpdated: (next: ProjectDetail) => boolean
  onReloadProject: (baseVersion: number) => Promise<ProjectDetail | undefined>
  onOpenApprovalReview: (revision: number) => void
  onBackToStage: () => void
}) {
  const { t } = useTranslation()
  const quotes = project.content.quotes
  const latestQuote = quotes.at(-1)
  const [baseVersion, setBaseVersion] = useState<number>(project.version)
  const [revising, setRevising] = useState(false)
  const [confirmReviseOpen, setConfirmReviseOpen] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [serverConflictMsg, setServerConflictMsg] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const hasVersionDrift = latestVersion !== baseVersion
  const conflictMsg = serverConflictMsg || (hasVersionDrift ? t('projects.common.conflict_hint') : '')
  const hasConflict = Boolean(conflictMsg)
  const selectedQuote = selectedRevision === null ? latestQuote : quotes.find((item) => item.revision === selectedRevision)
  const canMutateQuote = canWrite && project.stage === 5 && selectedQuote === latestQuote

  const editingDraft = editing && canMutateQuote && latestQuote?.status === 'draft'
  const busy = revising || refreshing
  useProjectDraftStatus(false, busy, hasConflict, !editingDraft)

  const handleChildProjectUpdated = (updated: ProjectDetail) => {
    if (!onProjectUpdated(updated)) return false
    setBaseVersion(updated.version)
    setServerConflictMsg('')
    return true
  }

  const handleExplicitRefresh = async () => {
    if (busy) return
    setRefreshing(true)
    try {
      const latest = await onReloadProject(baseVersion)
      if (latest) {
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

  const handleCreateDraft = async () => {
    if (!canMutateQuote || busy || hasConflict) return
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
      if (!handleChildProjectUpdated(updated)) return
      const nextLatest = updated.content.quotes.at(-1)
      notifications.show({
        message: t('projects.detail.quote.revise_success', { rev: nextLatest?.revision ?? 1 }),
        color: 'teal',
      })
      onToggleEditing(true, nextLatest?.revision)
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

  if (selectedRevision !== null && !selectedQuote) {
    return (
      <Alert color="orange" role="alert">
        {t('projects.common.not_found')}
        <Button variant="subtle" size="xs" onClick={onBackToStage}>{t('projects.common.back_to_project')}</Button>
      </Alert>
    )
  }

  // Editor mode when latest quote is draft and user can mutate
  if (editingDraft && latestQuote) {
    const previousQuote = quotes.length >= 2 ? quotes[quotes.length - 2] : undefined
    return (
      <QuoteDraftEditor
        key={`${project.id}-rev-${latestQuote.revision}`}
        project={project}
        quote={latestQuote}
        previousQuote={previousQuote}
        metadata={metadata}
        latestVersion={latestVersion}
        approvalChain={approvalChain}
        onProjectUpdated={handleChildProjectUpdated}
        onReloadProject={async (editorVersion) => {
          const latest = await onReloadProject(editorVersion)
          if (latest) {
            setBaseVersion(latest.version)
            setServerConflictMsg('')
          }
          return latest
        }}
        onClose={() => onToggleEditing(false)}
      />
    )
  }

  if (quotes.length === 0) {
    return (
      <Stack gap="md">
        {conflictMsg && (
          <ConflictAlert message={conflictMsg} onRefresh={handleExplicitRefresh} refreshing={refreshing} />
        )}
        {errorMsg && (
          <Alert color="red" role="alert">
            {errorMsg}
          </Alert>
        )}
        <Empty
          appearance="panel"
          mdiPath={mdiFileDocumentEditOutline}
          description={t(
            project.stage < 5 ? 'projects.detail.quote.empty_stage_before_5' : 'projects.detail.quote.empty_stage_5'
          )}
          action={
            canMutateQuote ? (
              <Button
                type="button"
                loading={revising}
                disabled={hasConflict}
                leftSection={<Icon path={mdiFileDocumentEditOutline} size={0.85} aria-hidden="true" />}
                onClick={handleCreateDraft}
              >
                {t('projects.detail.quote.create_draft')}
              </Button>
            ) : undefined
          }
        />
      </Stack>
    )
  }

  const activeQuote = selectedQuote ?? quotes[quotes.length - 1]
  const roundOptions = [...quotes].reverse().map((q) => ({
    value: String(q.revision),
    label: `R${q.revision} (${t(q === latestQuote ? 'projects.detail.quote.current_badge' : `projects.quoteStatus.${q.status}`)})`,
  }))
  const isLatestSelected = activeQuote.revision === latestQuote?.revision
  const pendingStepIdx =
    activeQuote.status === 'pending' ? activeQuote.steps.findIndex((s) => s.status === 'pending') : -1
  const pendingStep = pendingStepIdx >= 0 ? activeQuote.steps[pendingStepIdx] : undefined
  const rejectedStepIdx =
    activeQuote.status === 'rejected' ? activeQuote.steps.findIndex((s) => s.status === 'rejected') : -1
  const rejectedStep = rejectedStepIdx >= 0 ? activeQuote.steps[rejectedStepIdx] : undefined

  const canCurrentUserDecide = Boolean(
    metadata.canApprove &&
      project.stage === 5 &&
      isLatestSelected &&
      activeQuote.status === 'pending' &&
      pendingStep?.userId === metadata.userId
  )

  return (
    <Stack gap="md">
      {conflictMsg && (
        <ConflictAlert message={conflictMsg} onRefresh={handleExplicitRefresh} refreshing={refreshing} />
      )}
      {errorMsg && (
        <Alert color="red" role="alert">
          {errorMsg}
        </Alert>
      )}

      <Group justify="space-between" align="center" wrap="wrap" gap="sm">
        <Group gap="sm" align="center" wrap="wrap">
          <Title order={4}>{t('projects.detail.quote.title')}</Title>
          <QuoteStatusBadge status={activeQuote.status} />
          {quotes.length > 1 && (quotes.length > 3 ? (
            <AppSelect
              aria-label={t('projects.detail.quote.round_selector')}
              allowDeselect={false}
              disabled={busy}
              value={String(activeQuote.revision)}
              data={roundOptions}
              onChange={(val) => { if (val) onSelectRevision(Number(val)) }}
              maw="100%"
            />
          ) : (
            <SegmentedControl
              size="xs"
              disabled={busy}
              aria-label={t('projects.detail.quote.round_selector')}
              value={String(activeQuote.revision)}
              onChange={(val) => onSelectRevision(Number(val))}
              data={roundOptions}
            />
          ))}
        </Group>

        <Group gap="xs" wrap="wrap">
          {project.stage <= 5 && (
            <Button
              type="button"
              size="xs"
              variant="default"
              leftSection={<Icon path={mdiArrowLeft} size={0.75} aria-hidden="true" />}
              onClick={onBackToStage}
            >
              {t('projects.detail.tabs.stage')}
            </Button>
          )}
          {canCurrentUserDecide && (
            <Button type="button" size="xs" onClick={() => onOpenApprovalReview(activeQuote.revision)}>
              {t('projects.detail.quote.go_decision')}
            </Button>
          )}
          {canMutateQuote && latestQuote?.status === 'draft' && (
            <Button type="button" size="xs" disabled={hasConflict} onClick={() => onToggleEditing(true)}>
              {t('projects.detail.quote.edit_draft')}
            </Button>
          )}
          {canMutateQuote && latestQuote?.status === 'rejected' && (
            <Button type="button" size="xs" loading={revising} disabled={hasConflict} onClick={handleCreateDraft}>
              {t('projects.detail.stage.revise_after_reject')}
            </Button>
          )}
          {canMutateQuote && latestQuote?.status === 'approved' && (
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={revising || hasConflict}
              onClick={() => setConfirmReviseOpen(true)}
            >
              {t('projects.detail.stage.revise_approved')}
            </Button>
          )}
        </Group>
      </Group>

      {/* Summary strip */}
      <div className={classes.summaryStrip}>
        <div>
          <Text size="xs" c="dimmed">
            {t('projects.detail.quote.revision_label', { rev: activeQuote.revision })}
          </Text>
          <ProjectCodeBadge code={`${project.code}-R${activeQuote.revision}`} />
        </div>
        <div>
          <Text size="xs" c="dimmed">
            {t('projects.detail.quote.round_total', { rev: activeQuote.revision })}
          </Text>
          <Text size="sm" fw={700}>
            {formatMoney(activeQuote.total)}
          </Text>
        </div>
        <div>
          <Text size="xs" c="dimmed">
            {t('projects.detail.quote.snapshot_customer')}
          </Text>
          <Text size="sm" fw={500}>
            {activeQuote.customerName || project.customerName}
          </Text>
        </div>
        <div>
          <Text size="xs" c="dimmed">
            {t('projects.detail.quote.submitter')}
          </Text>
          <Text size="sm">
            {activeQuote.submittedBy ? resolveUserName(metadata.users, activeQuote.submittedBy, project.ownerName) : '—'}
          </Text>
        </div>
        <div>
          <Text size="xs" c="dimmed">
            {t('projects.detail.quote.submitted_at')}
          </Text>
          <Text size="sm" ff="monospace">
            {formatDateTime(activeQuote.submittedAt)}
          </Text>
        </div>
      </div>

      {activeQuote.status === 'pending' && (
        <Alert color="blue" variant="light" icon={<Icon path={mdiInformationOutline} size={0.85} aria-hidden="true" />}>
          <Text size="sm">{t('projects.detail.quote.locked_banner')}</Text>
        </Alert>
      )}

      {activeQuote.status === 'rejected' && rejectedStep && (
        <Alert
          color="red"
          variant="light"
          icon={<Icon path={mdiCloseCircleOutline} size={0.85} aria-hidden="true" />}
          title={t('projects.detail.quote.rejected_banner_title', { step: rejectedStepIdx + 1 })}
        >
          <Text size="sm">
            {rejectedStep.userName}：{rejectedStep.opinion}（{formatDateTime(rejectedStep.decidedAt)}）
          </Text>
        </Alert>
      )}

      <div className={classes.twoColEqual}>
        {/* Left: Approval Timeline */}
        <Stack gap="md" className={classes.panel}>
          <Title order={4}>{t('projects.detail.quote.progress_title')}</Title>

          {activeQuote.status === 'pending' && pendingStep && (
            <Alert color="yellow" variant="light" icon={<Icon path={mdiClockOutline} size={0.85} aria-hidden="true" />}>
              <Text size="sm" fw={500}>
                {t('projects.detail.quote.progress_current', {
                  current: pendingStepIdx + 1,
                  total: activeQuote.steps.length,
                  label: pendingStep.label,
                  user: pendingStep.userName,
                })}
              </Text>
            </Alert>
          )}

          {activeQuote.steps.length > 0 ? (
            <Stack gap="sm" className={classes.timeline}>
              {activeQuote.steps.map((step, index) => (
                <div key={`${step.userId}-${index}`} className={classes.timelineItem} data-status={step.status}>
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
                    <ApprovalStepBadge status={step.status} />
                  </Group>

                  {step.opinion && (
                    <Text size="xs" mt={4} className={classes.preserveLines}>
                      {t('projects.detail.quote.step_opinion', { opinion: step.opinion })}
                    </Text>
                  )}
                  {step.decidedAt && (
                    <Text size="xs" c="dimmed" ff="monospace" mt={2}>
                      {t('projects.detail.quote.step_time', { time: formatDateTime(step.decidedAt) })}
                    </Text>
                  )}
                  {step.status === 'pending' && (
                    <Text size="xs" c="dimmed" mt={4}>
                      {t('projects.detail.quote.step_pending_hint')}
                    </Text>
                  )}
                  {step.status === 'waiting' && (
                    <Text size="xs" c="dimmed" mt={4}>
                      {t('projects.detail.quote.step_waiting')}
                    </Text>
                  )}
                </div>
              ))}
            </Stack>
          ) : (
            <Text size="sm" c="dimmed">
              {t('projects.detail.quote.flow_subtitle')}
            </Text>
          )}
        </Stack>

        {/* Right: Read-only Quote Line Items & Note */}
        <Stack gap="md" className={classes.panel}>
          <Title order={4}>{t('projects.detail.quote.lines_title')}</Title>
          <QuoteLinesReadonlyTable lines={activeQuote.lines} total={activeQuote.total} />

          <Divider />

          <Stack gap={4}>
            <Text size="sm" fw={600}>
              {t('projects.detail.quote.note')}
            </Text>
            <Text size="sm" c={activeQuote.note ? undefined : 'dimmed'} className={classes.preserveLines}>
              {activeQuote.note || t('projects.detail.quote.no_note')}
            </Text>
          </Stack>
        </Stack>
      </div>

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
            onSubmitClick={handleCreateDraft}
          />
        </Stack>
      </DraggableModal>
    </Stack>
  )
}

export function QuoteLinesReadonlyTable({
  lines,
  total,
}: {
  lines: readonly QuoteLine[]
  total: number
}) {
  const { t } = useTranslation()
  return (
    <div className={responsive.regular}>
      <Table
        className={adminTable.table}
        verticalSpacing="xs"
        horizontalSpacing="sm"
        withTableBorder={false}
        withColumnBorders={false}
        withRowBorders={false}
        striped
      >
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={48}>{t('projects.detail.quote.col_index')}</Table.Th>
            <Table.Th>{t('projects.detail.quote.col_name')}</Table.Th>
            <Table.Th>{t('projects.detail.quote.col_spec')}</Table.Th>
            <Table.Th ta="right">{t('projects.detail.quote.col_qty')}</Table.Th>
            <Table.Th ta="right">{t('projects.detail.quote.col_price')}</Table.Th>
            <Table.Th ta="right">{t('projects.detail.quote.col_amount')}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody className={classes.quoteSnapshot}>
          {lines.map((line, index) => (
            <Table.Tr key={`${line.name}-${index}`}>
              <Table.Td data-label={t('projects.detail.quote.col_index')}>{index + 1}</Table.Td>
              <Table.Td className={responsive.pair} data-label={t('projects.detail.quote.col_name')}>
                <Text size="sm" fw={500}>
                  {line.name}
                </Text>
              </Table.Td>
              <Table.Td className={responsive.pair} data-label={t('projects.detail.quote.col_spec')}>
                <Text size="xs" c="dimmed" className={classes.preserveLines}>
                  {line.specification || '—'}
                </Text>
              </Table.Td>
              <Table.Td ta="right" data-label={t('projects.detail.quote.col_qty')}>
                <Text size="sm" ff="monospace">
                  {line.quantity} {line.unit}
                </Text>
              </Table.Td>
              <Table.Td ta="right" className={responsive.pair} data-label={t('projects.detail.quote.col_price')}>
                <Text size="sm" ff="monospace">
                  {formatMoney(line.unitPrice)}
                </Text>
              </Table.Td>
              <Table.Td ta="right" data-label={t('projects.detail.quote.col_amount')}>
                <Text size="sm" fw={600} ff="monospace">
                  {formatMoney(computeQuoteLineAmount(line.quantity, line.unitPrice))}
                </Text>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
        <Table.Tfoot>
          <Table.Tr className={classes.totalRow}>
            <Table.Td colSpan={5} ta="right">
              <Text size="sm" fw={700}>
                {t('projects.detail.quote.total')}
              </Text>
            </Table.Td>
            <Table.Td ta="right">
              <Text size="md" fw={700} ff="monospace">
                {formatMoney(total)}
              </Text>
            </Table.Td>
          </Table.Tr>
        </Table.Tfoot>
      </Table>
    </div>
  )
}

function QuoteDraftEditor({
  project,
  quote,
  previousQuote,
  metadata,
  latestVersion,
  approvalChain,
  onProjectUpdated,
  onReloadProject,
  onClose,
}: {
  project: ProjectDetail
  quote: ProjectQuote
  previousQuote?: ProjectQuote
  metadata: ProjectMetadata
  latestVersion: number
  approvalChain: ApprovalChain
  onProjectUpdated: (next: ProjectDetail) => boolean
  onReloadProject: (baseVersion: number) => Promise<ProjectDetail | undefined>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [lines, setLines] = useState<EditableLine[]>(() => toEditableLines(quote.lines))
  const [note, setNote] = useState(quote.note)
  const [savedDraft, setSavedDraft] = useState({ lines, note })
  const [showValidation, setShowValidation] = useState(false)
  const editorRef = useRef<HTMLDivElement>(null)
  const [baseVersion, setBaseVersion] = useState<number>(project.version)
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [serverConflictMsg, setServerConflictMsg] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  // Compare the raw inputs, not normalized amounts or transient row IDs.
  const dirty =
    note !== savedDraft.note ||
    lines.length !== savedDraft.lines.length ||
    lines.some((line, index) => {
      const saved = savedDraft.lines[index]
      return (
        line.name !== saved.name ||
        line.specification !== saved.specification ||
        line.unit !== saved.unit ||
        line.quantity !== saved.quantity ||
        line.unitPrice !== saved.unitPrice
      )
    })
  const busy = saving || submitting || refreshing
  const normalized = normalizeLines(lines)
  const hasVersionDrift = latestVersion !== baseVersion
  const conflictMsg = serverConflictMsg || (hasVersionDrift ? t('projects.common.conflict_hint') : '')
  const hasConflict = Boolean(conflictMsg)
  const bypass = useProjectDraftStatus(dirty, busy, hasConflict)
  const configSteps = approvalChain.steps
  const selfInChain = configSteps?.some((step) => step.userId === metadata.userId)
  const isResubmit = Boolean(previousQuote)
  const prevRejectedIdx =
    previousQuote?.status === 'rejected' ? previousQuote.steps.findIndex((s) => s.status === 'rejected') : -1
  const prevRejectedStep = prevRejectedIdx >= 0 ? previousQuote?.steps[prevRejectedIdx] : undefined

  const required = t('projects.common.required')
  const lineErrors = normalized.map((line) => {
    const errors: Partial<Record<keyof QuoteLine, string>> = {}
    if (!line.name) errors.name = required
    else if (line.name.length > 200) errors.name = t('projects.common.max_length', { max: 200 })
    if (line.specification.length > 1000) errors.specification = t('projects.common.max_length', { max: 1000 })
    if (!Number.isFinite(line.quantity)) errors.quantity = required
    else if (line.quantity <= 0 || line.quantity > 1000000 || !hasAtMostDecimals(line.quantity, 3)) {
      errors.quantity = '0.001 – 1,000,000'
    }
    if (!line.unit) errors.unit = required
    else if (line.unit.length > 20) errors.unit = t('projects.common.max_length', { max: 20 })
    if (!Number.isFinite(line.unitPrice)) errors.unitPrice = required
    else if (line.unitPrice < 0 || line.unitPrice > 100000000 || !hasAtMostDecimals(line.unitPrice, 2)) {
      errors.unitPrice = '0 – 100,000,000'
    }
    return errors
  })
  const firstInvalidRow = lineErrors.findIndex((errors) => Object.keys(errors).length > 0)
  const liveTotal = lineErrors.some((errors) => errors.quantity || errors.unitPrice) ? null : computeQuoteTotal(normalized)
  const totalLabel = liveTotal === null ? '—' : formatMoney(liveTotal)
  const noteError = note.length > 4000 ? t('projects.common.max_length', { max: 4000 }) : undefined
  const validationMessage = (() => {
    if (lines.length < 1 || lines.length > 100) return t('projects.detail.quote.validation_lines_count')
    if (firstInvalidRow >= 0) return t('projects.detail.quote.validation_line_fields', { row: firstInvalidRow + 1 })
    if (liveTotal === null || liveTotal <= 0 || liveTotal > 1000000000000) {
      return t('projects.detail.quote.validation_total')
    }
    return noteError
  })()

  const validateAll = () => {
    setShowValidation(Boolean(validationMessage))
    if (!validationMessage) return true
    setErrorMsg('')
    focusQuoteError(editorRef.current)
    return false
  }

  const handleExplicitRefresh = async () => {
    if (busy) return
    setRefreshing(true)
    try {
      const latest = await onReloadProject(baseVersion)
      if (!latest) {
        setErrorMsg(t('projects.common.reload_error'))
        return
      }
      const latestDraft = latest.content.quotes.at(-1)
      if (latest.stage === 5 && latestDraft && latestDraft.status === 'draft') {
        const nextLines = toEditableLines(latestDraft.lines)
        setLines(nextLines)
        setNote(latestDraft.note)
        setSavedDraft({ lines: nextLines, note: latestDraft.note })
        setBaseVersion(latest.version)
        setServerConflictMsg('')
        setErrorMsg('')
      } else {
        setServerConflictMsg('')
        setErrorMsg('')
        bypass(onClose)
      }
    } finally {
      setRefreshing(false)
    }
  }

  const saveDraftRequest = async () => {
    setErrorMsg('')
    setServerConflictMsg('')
    const updated = await writeProjects<ProjectDetail>(
      `/${project.id}/quote`,
      { version: baseVersion, lines: normalized, note },
      metadata.requestToken,
      'put'
    )
    const applied = onProjectUpdated(updated)
    if (applied) {
      setBaseVersion(updated.version)
      setSavedDraft({ lines, note })
    }
    return { updated, applied }
  }

  const handleSave = async () => {
    if (busy || hasConflict || !validateAll()) return
    setSaving(true)
    try {
      const { applied } = await saveDraftRequest()
      if (!applied) return
      notifications.show({ message: t('projects.detail.quote.saved_success'), color: 'teal' })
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

  const handleSaveAndSubmit = async () => {
    if (busy || hasConflict || approvalChain.status !== 'ready' || !validateAll()) return
    setSubmitting(true)
    try {
      // Finish the requested two-step write even after departure; never redirect another editor.
      const { updated: saved } = await saveDraftRequest()
      const submitted = await writeProjects<ProjectDetail>(
        `/${project.id}/quote/submit`,
        { version: saved.version },
        metadata.requestToken,
        'post'
      )
      if (!onProjectUpdated(submitted)) return
      setBaseVersion(submitted.version)
      notifications.show({ message: t('projects.detail.quote.submitted_success'), color: 'teal' })
      bypass(onClose)
    } catch (err) {
      if (isConflictError(err)) {
        setServerConflictMsg(getApiErrorMessage(err, t('projects.common.conflict_hint')))
      } else {
        setErrorMsg(getApiErrorMessage(err, t('projects.common.load_error')))
      }
    } finally {
      setSubmitting(false)
    }
  }

  const updateLine = (id: string, patch: Partial<EditableLine>) => {
    setLines((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  return (
    <Stack ref={editorRef} gap="md" aria-busy={busy}>
      <Group justify="space-between" align="center" wrap="wrap" gap="sm">
        <Group gap="xs" align="center">
          <Title order={3}>
            {t(isResubmit ? 'projects.detail.quote.resubmit_title' : 'projects.detail.quote.editor_title')}
          </Title>
          <QuoteStatusBadge status="draft" />
          <ProjectCodeBadge code={`${project.code}-R${quote.revision}`} />
        </Group>
        <Button
          type="button"
          size="xs"
          variant="default"
          disabled={busy}
          leftSection={<Icon path={mdiArrowLeft} size={0.75} aria-hidden="true" />}
          onClick={onClose}
        >
          {t('projects.common.back_to_project')}
        </Button>
      </Group>

      {prevRejectedStep && (
        <Alert
          color="red"
          variant="light"
          icon={<Icon path={mdiAlertCircleOutline} size={0.9} aria-hidden="true" />}
          title={t('projects.detail.quote.rejected_banner_title', { step: prevRejectedIdx + 1 })}
        >
          <Text size="sm">
            {prevRejectedStep.userName}：{prevRejectedStep.opinion}（{formatDateTime(prevRejectedStep.decidedAt)}）
          </Text>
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

      {showValidation && validationMessage && (
        <Alert color="red" role="alert" tabIndex={-1} data-quote-validation>
          {validationMessage}
        </Alert>
      )}

      <div className={classes.twoCol} inert={busy || undefined}>
        {/* Left: Editable Lines & Note */}
        <Stack gap="md" className={classes.panel}>
          <Title order={4}>{t('projects.detail.quote.lines_title')}</Title>

          <div className={responsive.wide}>
            <Table
              className={adminTable.table}
              layout="fixed"
              striped
              verticalSpacing="xs"
              horizontalSpacing="xs"
              withTableBorder={false}
              withColumnBorders={false}
              withRowBorders={false}
            >
              <Table.Thead>
                <Table.Tr>
                  <Table.Th w={180}>{t('projects.detail.quote.col_name')} *</Table.Th>
                  <Table.Th w={150}>{t('projects.detail.quote.col_spec')}</Table.Th>
                  <Table.Th w={105}>{t('projects.detail.quote.col_qty')} *</Table.Th>
                  <Table.Th w={85}>{t('projects.detail.quote.col_unit')} *</Table.Th>
                  <Table.Th w={130}>{t('projects.detail.quote.col_price')} *</Table.Th>
                  <Table.Th w={120} ta="right">
                    {t('projects.detail.quote.col_amount')}
                  </Table.Th>
                  <Table.Th w={56} ta="center">
                    {t('projects.detail.quote.col_action')}
                  </Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody className={classes.quoteEditor}>
                {lines.map((line, index) => {
                  const errors = lineErrors[index]
                  const { quantity, unitPrice } = normalized[index]
                  const fieldProps = (field: keyof QuoteLine, label: string) => ({
                    'aria-label': label,
                    label,
                    classNames: { root: classes.quoteField, label: responsive.fieldLabel },
                    required: field !== 'specification',
                    error:
                      showValidation && errors[field]
                        ? `${t('projects.detail.quote.col_index')} ${index + 1} · ${label} · ${errors[field]}`
                        : undefined,
                  })
                  return (
                    <Table.Tr key={line.id}>
                      <Table.Td className={responsive.pair}>
                        <TextInput
                          size="xs"
                          {...fieldProps('name', t('projects.detail.quote.col_name'))}
                          maxLength={200}
                          value={line.name}
                          onChange={(e) => updateLine(line.id, { name: e.currentTarget.value })}
                        />
                      </Table.Td>
                      <Table.Td className={responsive.full}>
                        <TextInput
                          size="xs"
                          {...fieldProps('specification', t('projects.detail.quote.col_spec'))}
                          maxLength={1000}
                          value={line.specification}
                          onChange={(e) => updateLine(line.id, { specification: e.currentTarget.value })}
                        />
                      </Table.Td>
                      <Table.Td>
                        <NumberInput
                          size="xs"
                          {...fieldProps('quantity', t('projects.detail.quote.col_qty'))}
                          clampBehavior="none"
                          min={0.001}
                          max={1000000}
                          decimalScale={3}
                          hideControls
                          value={line.quantity}
                          onChange={(val) => updateLine(line.id, { quantity: val })}
                        />
                      </Table.Td>
                      <Table.Td className={responsive.pair}>
                        <TextInput
                          size="xs"
                          {...fieldProps('unit', t('projects.detail.quote.col_unit'))}
                          maxLength={20}
                          value={line.unit}
                          onChange={(e) => updateLine(line.id, { unit: e.currentTarget.value })}
                        />
                      </Table.Td>
                      <Table.Td>
                        <NumberInput
                          size="xs"
                          {...fieldProps('unitPrice', t('projects.detail.quote.col_price'))}
                          clampBehavior="none"
                          min={0}
                          max={100000000}
                          decimalScale={2}
                          thousandSeparator=","
                          hideControls
                          value={line.unitPrice}
                          onChange={(val) => updateLine(line.id, { unitPrice: val })}
                        />
                      </Table.Td>
                      <Table.Td
                        ta="right"
                        className={responsive.pair}
                        data-label={t('projects.detail.quote.col_amount')}
                      >
                        <Group justify="flex-end" className={classes.quoteValue}>
                          <Text size="xs" fw={600} ff="monospace">
                            {errors.quantity || errors.unitPrice
                              ? '—'
                              : formatMoney(computeQuoteLineAmount(quantity, unitPrice))}
                          </Text>
                        </Group>
                      </Table.Td>
                      <Table.Td className={classes.quoteAction}>
                        <Group justify="center" className={classes.quoteValue}>
                          <RowAction
                            action="delete"
                            label={t('projects.detail.quote.remove_line')}
                            disabled={lines.length <= 1}
                            onClick={() => setLines((prev) => prev.filter((item) => item.id !== line.id))}
                          />
                        </Group>
                      </Table.Td>
                    </Table.Tr>
                  )
                })}
              </Table.Tbody>
            </Table>
          </div>

          <Group justify="space-between" align="center" wrap="wrap">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={lines.length >= 100}
              leftSection={<Icon path={mdiPlus} size={0.75} aria-hidden="true" />}
              onClick={() => setLines((prev) => [...prev, makeEmptyLine()])}
            >
              {t('projects.detail.quote.add_line')}
            </Button>
            <Text size="md" fw={700} ff="monospace">
              {t('projects.detail.quote.draft_total', { amount: totalLabel })}
            </Text>
          </Group>

          <Divider />

          <Textarea
            label={t('projects.detail.quote.note')}
            placeholder={t('projects.detail.quote.note_placeholder')}
            maxLength={4000}
            error={showValidation && noteError}
            autosize
            minRows={3}
            value={note}
            onChange={(e) => setNote(e.currentTarget.value)}
          />
        </Stack>

        {/* Right: Approval Chain Preview + Previous Round Record */}
        <Stack gap="md">
          {previousQuote && (
            <Stack gap="sm" className={classes.panel}>
              <Title order={4}>{t('projects.detail.quote.prev_round_title')}</Title>
              <Stack gap={6}>
                {previousQuote.steps.map((step, index) => (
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
            </Stack>
          )}

          <Stack gap="sm" className={classes.panel}>
            <Title order={4}>{t('projects.detail.quote.flow_title')}</Title>
            <Text size="xs" c="dimmed">
              {t(isResubmit ? 'projects.detail.quote.resubmit_flow_hint' : 'projects.detail.quote.flow_subtitle')}
            </Text>

            {configSteps ? (
              <Stack gap="xs">
                {configSteps.map((step, index) => (
                  <Group key={`${step.userId}-${index}`} justify="space-between" wrap="wrap" gap="xs">
                    <Group gap={6} wrap="nowrap" miw={0}>
                      <Badge variant="light" color="gray" flex="none">
                        {index + 1}
                      </Badge>
                      <Text size="sm" className={classes.preserveLines}>
                        {step.label} · {resolveUserName(metadata.users, step.userId)}
                      </Text>
                    </Group>
                    <Badge variant="outline" color="gray">
                      {t('projects.quoteStatus.draft')}
                    </Badge>
                  </Group>
                ))}
              </Stack>
            ) : (
              <ApprovalChainNotice chain={approvalChain} isAdmin={metadata.isAdmin} />
            )}

            {selfInChain && (
              <Alert color="orange" variant="light" icon={<Icon path={mdiAlertCircleOutline} size={0.85} aria-hidden="true" />}>
                <Text size="xs">{t('projects.detail.quote.self_approver_warning')}</Text>
              </Alert>
            )}

            <Alert color="blue" variant="light" icon={<Icon path={mdiInformationOutline} size={0.85} aria-hidden="true" />}>
              <Text size="xs">{t('projects.detail.quote.submit_lock_hint')}</Text>
            </Alert>
          </Stack>
        </Stack>
      </div>

      <Group justify="space-between" align="center" wrap="wrap" className={classes.actionBar}>
        <Button type="button" variant="default" disabled={busy} onClick={onClose}>
          {t('projects.common.back_to_project')}
        </Button>
        <Group gap="xs" wrap="nowrap">
          <Button type="button" variant="default" loading={saving} disabled={busy || hasConflict} onClick={handleSave}>
            {t(isResubmit ? 'projects.detail.quote.save_changes' : 'projects.detail.quote.save_draft')}
          </Button>
          <Button
            type="button"
            loading={submitting}
            disabled={busy || hasConflict || approvalChain.status !== 'ready'}
            onClick={handleSaveAndSubmit}
          >
            {t(isResubmit ? 'projects.detail.quote.resubmit_approval' : 'projects.detail.quote.submit_approval')}
          </Button>
        </Group>
      </Group>
    </Stack>
  )
}
