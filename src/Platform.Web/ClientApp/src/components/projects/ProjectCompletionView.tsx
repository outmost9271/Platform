import {
  Alert,
  Button,
  Divider,
  Group,
  Radio,
  Stack,
  Text,
  Textarea,
  Title,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import {
  mdiArrowLeft,
  mdiCheckCircleOutline,
  mdiInformationOutline,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { type FormEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { FormActions } from '@Components/ui/FormActions'
import classes from '@Styles/Projects.module.css'
import {
  ActivityTypeBadge,
  ConflictAlert,
  ProjectCodeBadge,
  ProjectResultBadge,
  ProjectSource,
  QuoteStatusBadge,
} from './ProjectBadges'
import rows from './ProjectRows.module.css'
import {
  formatDateTime,
  formatMoney,
  getApiErrorMessage,
  getBusinessToday,
  isConflictError,
  type ProjectDetail,
  type ProjectMetadata,
  resolveUserName,
  toBusinessDate,
  writeProjects,
} from './projectApi'

type CompletionOutcome = 'won' | 'lost' | 'invalid'

export function ProjectCompletionForm({
  project,
  metadata,
  onCancel,
  onCompleted,
  onReloadProject,
}: {
  project: ProjectDetail
  metadata: ProjectMetadata
  onCancel: () => void
  onCompleted: (updated: ProjectDetail) => boolean
  onReloadProject: (baseVersion: number) => Promise<ProjectDetail | undefined>
}) {
  const { t } = useTranslation()
  const minDate = toBusinessDate(project.createdAt)
  const maxDate = getBusinessToday()

  const [result, setResult] = useState<CompletionOutcome>('won')
  const [date, setDate] = useState<string | null>(maxDate)
  const [note, setNote] = useState('')
  const [baseVersion, setBaseVersion] = useState<number>(project.version)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [serverConflictMsg, setServerConflictMsg] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const busy = saving || refreshing
  const hasVersionDrift = project.version !== baseVersion
  const conflictMsg = serverConflictMsg || (hasVersionDrift ? t('projects.common.conflict_hint') : '')
  const hasConflict = Boolean(conflictMsg)
  const latestQuote = project.content.quotes.at(-1)

  if (!project.canComplete) {
    return (
      <Stack gap="md">
        <Alert color="orange" role="alert">
          <Stack gap="xs">
            <Text size="sm">{t('projects.detail.complete.not_ready')}</Text>
            <div>
              <Button type="button" size="xs" variant="default" onClick={onCancel}>
                {t('projects.common.back_to_project')}
              </Button>
            </div>
          </Stack>
        </Alert>
      </Stack>
    )
  }

  const handleExplicitRefresh = async () => {
    if (busy) return
    setRefreshing(true)
    try {
      const latest = await onReloadProject(baseVersion)
      if (latest) {
        setBaseVersion(latest.version)
        setResult('won')
        setDate(maxDate)
        setNote('')
        setServerConflictMsg('')
        setErrorMsg('')
      } else {
        setErrorMsg(t('projects.common.reload_error'))
      }
    } finally {
      setRefreshing(false)
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || hasConflict) return
    if (!date || date < minDate || date > maxDate) {
      setErrorMsg(t('projects.detail.complete.date_error', { min: minDate, max: maxDate }))
      return
    }
    if (!note.trim() || note.trim().length > 500) {
      setErrorMsg(t('projects.detail.complete.note_error'))
      return
    }
    setSaving(true)
    setErrorMsg('')
    setServerConflictMsg('')
    try {
      const updated = await writeProjects<ProjectDetail>(
        `/${project.id}/complete`,
        {
          version: baseVersion,
          result,
          date,
          note: note.trim(),
        },
        metadata.requestToken,
        'post'
      )
      if (!onCompleted(updated)) return
      setBaseVersion(updated.version)
      notifications.show({ message: t('projects.detail.complete.success'), color: 'teal' })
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

  const outcomeCards: { value: CompletionOutcome; label: string; desc: string }[] = [
    { value: 'won', label: t('projects.results.won'), desc: t('projects.detail.complete.won_desc') },
    { value: 'lost', label: t('projects.results.lost'), desc: t('projects.detail.complete.lost_desc') },
    { value: 'invalid', label: t('projects.results.invalid'), desc: t('projects.detail.complete.invalid_desc') },
  ]

  return (
    <form onSubmit={handleSubmit} aria-busy={busy}>
      <Stack gap="md">
        <Stack gap={2}>
          <Group justify="space-between" gap="sm">
            <Title order={3}>{t('projects.detail.complete.title')}</Title>
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={busy}
              leftSection={<Icon path={mdiArrowLeft} size={0.75} aria-hidden="true" />}
              onClick={onCancel}
            >
              {t('projects.common.back_to_project')}
            </Button>
          </Group>
          <Text size="sm" c="dimmed">
            {t('projects.detail.complete.subtitle')}
          </Text>
        </Stack>

        {conflictMsg && (
          <ConflictAlert message={conflictMsg} onRefresh={handleExplicitRefresh} refreshing={refreshing} />
        )}
        {errorMsg && (
          <Alert color="red" role="alert">
            {errorMsg}
          </Alert>
        )}

        <div className={classes.twoCol} inert={busy || undefined}>
          <Stack gap="md" className={classes.panel}>
            <Title order={4}>{t('projects.detail.complete.select_result')}</Title>

            <Radio.Group
              aria-label={t('projects.detail.complete.select_result')}
              value={result}
              onChange={(val) => setResult(val as CompletionOutcome)}
            >
              <div className={classes.outcomeGrid}>
                {outcomeCards.map((item) => (
                  <Radio.Card
                    key={item.value}
                    value={item.value}
                    radius="md"
                    p="sm"
                    className={classes.outcomeCard}
                  >
                    <div className={rows.detailRow}>
                      <Radio.Indicator />
                      <Text size="sm" fw={600}>
                        {item.label}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {item.desc}
                      </Text>
                    </div>
                  </Radio.Card>
                ))}
              </div>
            </Radio.Group>

            <WorkDatePickerInput
              label={t('projects.detail.complete.date')}
              description={t('projects.detail.complete.date_range_hint', { min: minDate, max: maxDate })}
              required
              minDate={minDate}
              maxDate={maxDate}
              value={date}
              onChange={(value) => { if (!busy) setDate(value) }}
            />

            <Stack gap={4}>
              <Textarea
                label={t('projects.detail.complete.note')}
                placeholder={t('projects.detail.complete.note_placeholder')}
                description={t('projects.detail.complete.note_hint')}
                required
                maxLength={500}
                autosize
                minRows={4}
                value={note}
                onChange={(e) => setNote(e.currentTarget.value)}
              />
              <Text size="xs" c="dimmed" ta="right">
                {note.length} / 500
              </Text>
            </Stack>
          </Stack>

          <Stack gap="md" className={classes.panel}>
            <Title order={4}>{t('projects.detail.complete.summary_title')}</Title>
            <dl className={classes.kvList}>
              <dt>{t('projects.create.name')}</dt>
              <dd>{project.name}</dd>
              <dt>{t('projects.detail.basic.source_type')}</dt>
              <dd>
                <ProjectSource leadCode={project.leadCode} />
              </dd>
              <dt>{t('projects.create.customer')}</dt>
              <dd>{project.customerName}</dd>
              <dt>{t('projects.create.owner')}</dt>
              <dd>{project.ownerName}</dd>
              <dt>{t('projects.create.expected_date')}</dt>
              <dd>{project.expectedDate}</dd>
              {latestQuote && (
                <>
                  <dt>{t('projects.detail.completed.final_quote')}</dt>
                  <dd>
                    <Group gap={6}>
                      <ProjectCodeBadge code={`${project.code}-R${latestQuote.revision}`} />
                      <Text size="sm">{formatMoney(latestQuote.total)}</Text>
                    </Group>
                  </dd>
                </>
              )}
            </dl>

            <Divider />

            <Stack gap="xs">
              <Group gap={6} wrap="nowrap">
                <Icon path={mdiCheckCircleOutline} size={0.8} color="var(--mantine-color-teal-6)" aria-hidden="true" />
                <Text size="sm">{t('projects.detail.stage.gate_stages')}</Text>
              </Group>
              <Group gap={6} wrap="nowrap">
                <Icon path={mdiCheckCircleOutline} size={0.8} color="var(--mantine-color-teal-6)" aria-hidden="true" />
                <Text size="sm">{t('projects.detail.stage.gate_quote')}</Text>
              </Group>
            </Stack>

            <Alert color="blue" variant="light" icon={<Icon path={mdiInformationOutline} size={0.85} aria-hidden="true" />}>
              <Text size="xs">{t('projects.detail.complete.summary_tip')}</Text>
            </Alert>
          </Stack>
        </div>

        <Group justify="space-between" align="center" wrap="wrap" className={classes.actionBar}>
          <Text size="sm" c="dimmed">
            {t('projects.common.unsaved_hint')}
          </Text>
          <FormActions
            onCancel={onCancel}
            cancelLabel={t('projects.common.back_to_project')}
            cancelDisabled={busy}
            submitLabel={t('projects.detail.complete.submit')}
            saving={saving}
            submitDisabled={busy || hasConflict}
          />
        </Group>
      </Stack>
    </form>
  )
}

export function CompletedSummaryPanel({
  project,
  metadata,
  onOpenQuoteTab,
  onOpenHistoryTab,
}: {
  project: ProjectDetail
  metadata: ProjectMetadata
  onOpenQuoteTab: () => void
  onOpenHistoryTab: () => void
}) {
  const { t } = useTranslation()
  const finalQuote = project.content.quotes.at(-1)
  const completedEvent = [...project.content.events].reverse().find((evt) => evt.type === 'complete')
  const operatorName = project.content.completedBy
    ? resolveUserName(metadata.users, project.content.completedBy, completedEvent?.userName ?? project.ownerName)
    : completedEvent?.userName ?? project.ownerName

  const milestoneEvents = project.content.events
    .filter((evt) => ['create', 'advance', 'submit', 'approval', 'complete'].includes(evt.type))
    .slice(-5)

  return (
    <Stack gap="md">
      <div className={classes.twoCol}>
        <Stack gap="md" className={classes.panel}>
          <Title order={4}>{t('projects.detail.completed.info_title')}</Title>
          <div className={classes.summaryStrip}>
            <div>
              <Text size="xs" c="dimmed">
                {t('projects.detail.completed.result')}
              </Text>
              <Group mt={4}>
                <ProjectResultBadge result={project.result} />
              </Group>
            </div>
            <div>
              <Text size="xs" c="dimmed">
                {t('projects.detail.completed.date')}
              </Text>
              <Text size="sm" fw={600} ff="monospace" mt={4}>
                {project.completedDate ?? '—'}
              </Text>
            </div>
            <div>
              <Text size="xs" c="dimmed">
                {t('projects.detail.completed.operator')}
              </Text>
              <Text size="sm" fw={500} mt={4}>
                {operatorName}
              </Text>
            </div>
          </div>

          <Divider />

          <Stack gap={4}>
            <Text size="xs" c="dimmed">
              {t('projects.detail.completed.note')}
            </Text>
            <Text size="sm" className={classes.preserveLines}>
              {project.content.completionNote || '—'}
            </Text>
          </Stack>
        </Stack>

        <Stack gap="md" className={classes.panel}>
          <Title order={4}>{t('projects.detail.completed.final_quote')}</Title>
          {finalQuote ? (
            <>
              <dl className={classes.kvList}>
                <dt>{t('projects.detail.quote.revision_label', { rev: finalQuote.revision })}</dt>
                <dd className={rows.badgeValue}>
                  <ProjectCodeBadge code={`${project.code}-R${finalQuote.revision}`} />
                </dd>
                <dt>{t('projects.detail.quote.title')}</dt>
                <dd className={rows.badgeValue}>
                  <QuoteStatusBadge status={finalQuote.status} />
                </dd>
                <dt>{t('projects.detail.quote.total')}</dt>
                <dd>
                  <Text fw={700} ff="monospace">
                    {formatMoney(finalQuote.total)}
                  </Text>
                </dd>
                <dt>{t('projects.detail.quote.snapshot_customer')}</dt>
                <dd>{finalQuote.customerName || project.customerName}</dd>
              </dl>
              <Button type="button" size="xs" variant="default" onClick={onOpenQuoteTab}>
                {t('projects.detail.completed.view_quote_records')}
              </Button>
            </>
          ) : (
            <Text size="sm" c="dimmed">
              {t('projects.common.no_data')}
            </Text>
          )}
        </Stack>
      </div>

      <div className={classes.twoCol}>
        <Stack gap="sm" className={classes.panel}>
          <Group className={rows.panelHeading}>
            <Title order={4}>{t('projects.detail.completed.basic_summary')}</Title>
          </Group>
          <dl className={classes.kvList}>
            <dt>{t('projects.create.name')}</dt>
            <dd>{project.name}</dd>
            <dt>{t('projects.create.customer')}</dt>
            <dd>{project.customerName}</dd>
            <dt>{t('projects.create.owner')}</dt>
            <dd>{project.ownerName}</dd>
            <dt>{t('projects.detail.basic.source_type')}</dt>
            <dd>
              <ProjectSource leadCode={project.leadCode} />
            </dd>
            <dt>{t('projects.create.requirement')}</dt>
            <dd className={classes.preserveLines}>{project.content.requirement}</dd>
            <dt>{t('projects.create.budget')}</dt>
            <dd className={classes.preserveLines}>{project.content.budget}</dd>
          </dl>
        </Stack>

        <Stack gap="sm" className={classes.panel}>
          <Group justify="space-between" className={rows.panelHeading}>
            <Title order={4}>{t('projects.detail.completed.timeline')}</Title>
            <Button type="button" size="xs" variant="subtle" onClick={onOpenHistoryTab}>
              {t('projects.detail.completed.view_all_history')}
            </Button>
          </Group>
          <Stack gap="xs">
            {milestoneEvents.map((evt, index) => (
              <div key={`${evt.time}-${index}`} className={rows.detailRow}>
                <Text size="xs" ff="monospace" c="dimmed">
                  {formatDateTime(evt.time)}
                </Text>
                <Group gap={6} wrap="nowrap">
                  <ActivityTypeBadge type={evt.type} />
                  <Text size="xs" fw={600} flex={1}>
                    {evt.userName}
                  </Text>
                </Group>
                <Text size="xs" c="dimmed" className={classes.preserveLines}>
                  {evt.description}
                </Text>
              </div>
            ))}
          </Stack>
        </Stack>
      </div>

      <Alert color="gray" variant="light" icon={<Icon path={mdiInformationOutline} size={0.85} aria-hidden="true" />}>
        <Text size="sm">{t('projects.common.completed_readonly')}</Text>
      </Alert>
    </Stack>
  )
}
