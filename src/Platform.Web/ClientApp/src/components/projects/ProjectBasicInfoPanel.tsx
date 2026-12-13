import { Alert, Badge, Divider, Group, Stack, Text, Textarea, TextInput, Title } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiInformationOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { AppSelect, type AppSelectProps } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import classes from '@Styles/Projects.module.css'
import { CustomerSearchSelect } from './CustomerSearchSelect'
import { ConflictAlert, ProjectCodeBadge, ProjectResultBadge } from './ProjectBadges'
import { useProjectDraftStatus } from './ProjectDraftGuard'
import rows from './ProjectRows.module.css'
import {
  type BasicInput,
  basicInputFromProject,
  formatDateTime,
  getApiErrorMessage,
  getStageName,
  isConflictError,
  type ProjectDetail,
  type ProjectMetadata,
  writeProjects,
} from './projectApi'

const fieldOrder: AppSelectProps['inputWrapperOrder'] = ['label', 'input', 'description', 'error']

export function ProjectBasicInfoPanel({
  project,
  latestVersion,
  metadata,
  canWrite,
  onProjectUpdated,
  onReloadProject,
}: {
  project: ProjectDetail
  latestVersion: number
  metadata: ProjectMetadata
  canWrite: boolean
  onProjectUpdated: (next: ProjectDetail) => boolean
  onReloadProject: (baseVersion: number) => Promise<ProjectDetail | undefined>
}) {
  const { t } = useTranslation()
  const [baseVersion, setBaseVersion] = useState<number>(project.version)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [serverConflictMsg, setServerConflictMsg] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const isCompleted = project.stage === 6
  const readOnly = isCompleted || !canWrite
  const hasSubmittedQuote = project.content.quotes.some((q) => q.submittedAt != null)
  const customerLocked = readOnly || hasSubmittedQuote
  const reqBudgetLocked = readOnly || project.stage > 1
  const ownerLocked = readOnly || !metadata.isAdmin

  const requiredMsg = t('projects.common.required')
  const form = useForm<BasicInput>({
    initialValues: basicInputFromProject(project),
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

  const busy = saving || refreshing
  const dirty = form.isDirty()
  const hasVersionDrift = latestVersion !== baseVersion
  const conflictMsg = serverConflictMsg || (hasVersionDrift ? t('projects.common.conflict_hint') : '')
  const hasConflict = Boolean(conflictMsg)
  useProjectDraftStatus(dirty, busy, hasConflict)

  const ownerOptions = (() => {
    const items = metadata.users.map((u) => ({ value: u.id, label: u.name }))
    if (project.ownerId && !items.some((u) => u.value === project.ownerId)) {
      items.push({ value: project.ownerId, label: project.ownerName })
    }
    return items
  })()

  const handleExplicitRefresh = async () => {
    if (busy) return
    setRefreshing(true)
    try {
      const latest = await onReloadProject(baseVersion)
      if (latest) {
        const nextValues = basicInputFromProject(latest)
        form.setValues(nextValues)
        form.resetDirty(nextValues)
        form.clearErrors()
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

  const handleSubmit = form.onSubmit(async (values) => {
    if (readOnly || busy || hasConflict) return
    setSaving(true)
    setErrorMsg('')
    setServerConflictMsg('')
    try {
      const input: BasicInput = {
        name: values.name.trim(),
        customerId: hasSubmittedQuote ? project.customerId : values.customerId,
        ownerId: metadata.isAdmin ? values.ownerId : project.ownerId,
        requirement: project.stage > 1 ? project.content.requirement : values.requirement.trim(),
        budget: project.stage > 1 ? project.content.budget : values.budget.trim(),
        expectedDate: values.expectedDate,
      }
      const updated = await writeProjects<ProjectDetail>(
        `/${project.id}/basic`,
        { version: baseVersion, input },
        metadata.requestToken,
        'put'
      )
      if (!onProjectUpdated(updated)) return
      const nextValues = basicInputFromProject(updated)
      form.setValues(nextValues)
      form.resetDirty(nextValues)
      setBaseVersion(updated.version)
      notifications.show({ message: t('projects.detail.basic.saved_success'), color: 'teal' })
    } catch (err) {
      if (isConflictError(err)) {
        setServerConflictMsg(getApiErrorMessage(err, t('projects.common.conflict_hint')))
      } else {
        setErrorMsg(getApiErrorMessage(err, t('projects.common.load_error')))
      }
    } finally {
      setSaving(false)
    }
  })

  return (
    <form onSubmit={handleSubmit} aria-busy={busy}>
      <Stack gap="md">
        {readOnly && (
          <Alert color="gray" variant="light" icon={<Icon path={mdiInformationOutline} size={0.85} aria-hidden="true" />}>
            <Text size="sm">
              {t(isCompleted ? 'projects.common.completed_readonly' : 'projects.common.readonly_notice')}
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

        <div className={classes.twoCol} inert={busy || undefined}>
          <Stack gap="md" className={classes.panel}>
            <Group justify="space-between" align="center">
              <Title order={4}>{t('projects.detail.basic.title')}</Title>
              <Badge variant="outline" color={readOnly ? 'gray' : undefined}>
                {t(readOnly ? 'projects.detail.basic.readonly_badge' : 'projects.detail.basic.editing_badge')}
              </Badge>
            </Group>

            <TextInput
              label={t('projects.create.name')}
              required
              maxLength={200}
              disabled={readOnly}
              {...form.getInputProps('name')}
            />

            <div className={classes.formRow2}>
              <CustomerSearchSelect
                label={t('projects.create.customer')}
                required
                disabled={customerLocked}
                description={hasSubmittedQuote && !readOnly ? t('projects.detail.basic.customer_locked') : undefined}
                value={form.values.customerId || null}
                fallbackName={project.customerName}
                error={form.errors.customerId}
                onChange={(val) => form.setFieldValue('customerId', val ?? '')}
              />

              <AppSelect
                label={t('projects.create.owner')}
                required
                searchable
                allowDeselect={false}
                disabled={ownerLocked}
                inputWrapperOrder={fieldOrder}
                description={!metadata.isAdmin && !readOnly ? t('projects.detail.basic.owner_locked') : undefined}
                data={ownerOptions}
                value={form.values.ownerId || null}
                error={form.errors.ownerId}
                onChange={(val) => form.setFieldValue('ownerId', val ?? project.ownerId)}
              />
            </div>

            <Divider />
            <Title order={4}>{t('projects.create.requirement_section')}</Title>

            <Textarea
              label={t('projects.create.requirement')}
              required
              maxLength={4000}
              autosize
              minRows={3}
              disabled={reqBudgetLocked}
              description={project.stage > 1 && !readOnly ? t('projects.detail.basic.req_budget_locked') : undefined}
              {...form.getInputProps('requirement')}
            />

            <WorkDatePickerInput
              label={t('projects.create.expected_date')}
              required
              disabled={readOnly}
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
              disabled={reqBudgetLocked}
              description={project.stage > 1 && !readOnly ? t('projects.detail.basic.req_budget_locked') : undefined}
              {...form.getInputProps('budget')}
            />
          </Stack>

          <Stack gap="md">
            <Stack gap="sm" className={classes.panel}>
              <Title order={4}>{t('projects.detail.basic.source_card')}</Title>
              <dl className={classes.kvList}>
                <dt>{t('projects.detail.basic.source_type')}</dt>
                <dd>{project.leadCode ? t('projects.source.lead') : t('projects.source.sales')}</dd>
                {project.leadCode && (
                  <>
                    <dt>{t('projects.detail.basic.source_lead')}</dt>
                    <dd className={rows.badgeValue}>
                      <ProjectCodeBadge code={project.leadCode} />
                    </dd>
                  </>
                )}
                <dt>{t('projects.detail.basic.created_at')}</dt>
                <dd>{formatDateTime(project.createdAt)}</dd>
                <dt>{t('projects.detail.basic.updated_at')}</dt>
                <dd>{formatDateTime(project.updatedAt)}</dd>
              </dl>
            </Stack>

            <Stack gap="sm" className={classes.panel}>
              <dl className={classes.kvList}>
                <dt>{t('projects.detail.basic.current_stage')}</dt>
                <dd>
                  {project.stage} · {getStageName(metadata.stages, project.stage, t('projects.stages.completed'))}
                </dd>
                <dt>{t('projects.detail.basic.current_result')}</dt>
                <dd className={rows.badgeValue}>
                  <ProjectResultBadge result={project.result} />
                </dd>
              </dl>
            </Stack>
          </Stack>
        </div>

        {!readOnly && (
          <Group justify="space-between" align="center" wrap="wrap" className={classes.actionBar}>
            <Text size="xs" c="dimmed" className={rows.hint}>
              <Icon path={mdiInformationOutline} size="1lh" aria-hidden="true" />
              {t('projects.detail.basic.tip')}
            </Text>
            <FormActions
              onCancel={() => {
                const baseline = basicInputFromProject(project)
                form.setValues(baseline)
                form.resetDirty(baseline)
                form.clearErrors()
                if (!hasConflict) setBaseVersion(project.version)
              }}
              cancelLabel={t('projects.common.reset')}
              cancelDisabled={busy}
              submitLabel={t('projects.detail.basic.save')}
              saving={saving}
              submitDisabled={!dirty || hasConflict}
            />
          </Group>
        )}
      </Stack>
    </form>
  )
}
