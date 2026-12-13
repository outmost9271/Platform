import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Breadcrumbs,
  Button,
  Divider,
  Group,
  List,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import {
  mdiArrowDown,
  mdiArrowUp,
  mdiInformationOutline,
  mdiPlus,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { type SubmitEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import useSWR from 'swr'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { RowAction } from '@Components/ui/RowAction'
import adminTable from '@Styles/AdminListTable.module.css'
import classes from '@Styles/Projects.module.css'
import settings from './ApprovalSettingsView.module.css'
import { focusQuoteError } from './focusQuoteError'
import { ConflictAlert } from './ProjectBadges'
import { useProjectSession } from './useProjectSession'
import {
  type ApprovalConfiguration,
  type ApprovalStepConfig,
  createConflictReload,
  getApiErrorMessage,
  isConflictError,
  isProjectUnavailable,
  loadProjectsData,
  type ProjectMetadata,
  projectsBaseUrl,
  writeProjects,
} from './projectApi'

interface EditableStep extends ApprovalStepConfig {
  id: string
}

let stepSeq = 1
const toEditableSteps = (steps: readonly ApprovalStepConfig[]): EditableStep[] => {
  if (steps.length >= 2) {
    return steps.map((step) => ({ id: `step-${stepSeq++}`, label: step.label, userId: step.userId }))
  }
  const seeded = steps.map((step) => ({ id: `step-${stepSeq++}`, label: step.label, userId: step.userId }))
  while (seeded.length < 2) {
    seeded.push({ id: `step-${stepSeq++}`, label: '', userId: '' })
  }
  return seeded
}

export function ApprovalSettingsView({ metadata }: { metadata: ProjectMetadata }) {
  const { t } = useTranslation()
  const url = `${projectsBaseUrl}/approval-settings`
  const { bind, isCurrent } = useProjectSession(metadata.userId, url)
  const { data, error, isValidating, mutate } = useSWR(url, loadProjectsData<ApprovalConfiguration>, {
    keepPreviousData: false,
    refreshInterval: 0,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
  })

  const readOnly = !metadata.isAdmin
  const awaitingEmptyCheck = readOnly && data?.steps.length === 0 && (isValidating || error)
  const settingsData = isProjectUnavailable(error) || awaitingEmptyCheck ? undefined : data

  return (
    <Stack ref={bind} gap="md">
      <Breadcrumbs>
        <Anchor component={Link} to="/projects" size="sm">
          {t('projects.title')}
        </Anchor>
        {metadata.canApprove && (
          <Anchor component={Link} to="/projects/approvals" size="sm">
            {t('projects.tabs.approvals')}
          </Anchor>
        )}
        <Text size="sm" c="dimmed">
          {t('projects.tabs.settings')}
        </Text>
      </Breadcrumbs>

      <Stack gap={2}>
        <Title order={2}>{t('projects.settings.title')}</Title>
        <Text size="sm" c="dimmed">
          {t('projects.settings.subtitle')}
        </Text>
      </Stack>

      <Divider />

      {readOnly && (
        <Alert color="gray" variant="light" icon={<Icon path={mdiInformationOutline} size={0.85} aria-hidden="true" />}>
          <Text size="sm">{t('projects.settings.readonly_banner')}</Text>
        </Alert>
      )}

      {error && (
        <RetryNotice
          loading={isValidating}
          onRetry={() => void mutate().catch(() => {})}
          retryLabel={t('projects.common.retry')}
        >
          {t('projects.common.load_error')}
        </RetryNotice>
      )}

      {!settingsData && !error && (
        <PendingRegion minHeight={224}>
          <Stack gap="sm" role="status" aria-label={t('projects.detail.stage.chain_loading')}>
            <Skeleton height={24} width="60%" />
            <Skeleton height={36} />
            <Skeleton height={36} />
          </Stack>
        </PendingRegion>
      )}
      {settingsData && (
        <ApprovalSettingsForm
          key={readOnly ? settingsData.version : metadata.userId}
          data={settingsData}
          metadata={metadata}
          readOnly={readOnly}
          onReload={createConflictReload(url, settingsData, mutate, isCurrent)}
          onSaved={(saved) => {
            if (!isCurrent(saved.version)) return false
            void mutate(saved, { revalidate: false })
            return true
          }}
        />
      )}
    </Stack>
  )
}

function ApprovalSettingsForm({
  data,
  metadata,
  readOnly,
  onReload,
  onSaved,
}: {
  data: ApprovalConfiguration
  metadata: ProjectMetadata
  readOnly: boolean
  onReload: (baseVersion: number) => Promise<ApprovalConfiguration | undefined>
  onSaved: (saved: ApprovalConfiguration) => boolean
}) {
  const { t } = useTranslation()
  const [steps, setSteps] = useState<EditableStep[]>(() => toEditableSteps(data.steps))
  const [savedSteps, setSavedSteps] = useState<ApprovalStepConfig[]>(() =>
    toEditableSteps(data.steps).map(({ label, userId }) => ({ label, userId }))
  )
  const [baseVersion, setBaseVersion] = useState<number>(data.version)
  const [saving, setSaving] = useState(false)
  const [showValidation, setShowValidation] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [serverConflictMsg, setServerConflictMsg] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const busy = saving || refreshing
  const hasVersionDrift = data.version !== baseVersion
  const conflictMsg = serverConflictMsg || (hasVersionDrift ? t('projects.common.conflict_hint') : '')
  const hasConflict = Boolean(conflictMsg)
  const userOptions = metadata.users.map((u) => ({ value: u.id, label: u.name }))

  const handleExplicitRefresh = async () => {
    if (busy) return
    setRefreshing(true)
    try {
      const latest = await onReload(baseVersion)
      if (latest) {
        const nextSteps = toEditableSteps(latest.steps)
        setSteps(nextSteps)
        setSavedSteps(nextSteps.map(({ label, userId }) => ({ label, userId })))
        setBaseVersion(latest.version)
        setShowValidation(false)
        setServerConflictMsg('')
        setErrorMsg('')
      } else {
        setErrorMsg(t('projects.common.reload_error'))
      }
    } finally {
      setRefreshing(false)
    }
  }

  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= steps.length) return
    setSteps((prev) => {
      const next = [...prev]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  const invalidCount = steps.length < 2 || steps.length > 10
  const firstLevel = new Map<string, number>()
  const stepErrors = steps.map(({ label, userId }, index) => {
    const errors: Partial<Record<keyof ApprovalStepConfig, string>> = {}
    const row = index + 1
    const name = label.trim()
    if (!name || name.length > 100) errors.label = t('projects.settings.validation_label', { row })
    const first = firstLevel.get(userId)
    if (!userId) {
      errors.userId = t('projects.settings.validation_approver', { row })
    } else if (first !== undefined) {
      errors.userId = t('projects.settings.validation_duplicate', { row, first })
    } else {
      firstLevel.set(userId, row)
    }
    return errors
  })

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (readOnly || busy || hasConflict) return
    const invalid = invalidCount || stepErrors.some((errors) => errors.label || errors.userId)
    setShowValidation(invalid)
    setErrorMsg('')
    if (invalid) {
      focusQuoteError(event.currentTarget)
      return
    }
    setSaving(true)
    setServerConflictMsg('')
    try {
      const payload = {
        version: baseVersion,
        steps: steps.map((step) => ({ label: step.label.trim(), userId: step.userId })),
      }
      const saved = await writeProjects<ApprovalConfiguration>('/approval-settings', payload, metadata.requestToken, 'put')
      if (!onSaved(saved)) return
      const nextSteps = toEditableSteps(saved.steps)
      setSteps(nextSteps)
      setSavedSteps(nextSteps.map(({ label, userId }) => ({ label, userId })))
      setBaseVersion(saved.version)
      notifications.show({ message: t('projects.settings.saved_success'), color: 'teal' })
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

  return (
    <form noValidate onSubmit={handleSubmit} aria-busy={busy}>
          <Stack gap="md">
            {conflictMsg && (
              <ConflictAlert message={conflictMsg} onRefresh={handleExplicitRefresh} refreshing={refreshing} />
            )}
            {errorMsg && (
              <Alert color="red" role="alert">
                {errorMsg}
              </Alert>
            )}

            <Stack gap="md" className={classes.panel} inert={busy || undefined}>
              <Alert color="gray" variant="light">
                <Text size="sm" fw={500}>
                  {t('projects.settings.scope')}
                </Text>
              </Alert>

              {readOnly && data.steps.length === 0 ? (
                <Alert color="orange" variant="light">
                  <Text size="sm">{t('projects.detail.stage.chain_not_configured')}</Text>
                </Alert>
              ) : (
                <div className={settings.steps}>
                  <Table
                    className={adminTable.table}
                    layout="fixed"
                    verticalSpacing="sm"
                    horizontalSpacing="sm"
                    withTableBorder={false}
                    withColumnBorders={false}
                    withRowBorders={false}
                  >
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th scope="col" w={90}>{t('projects.settings.col_order')}</Table.Th>
                        <Table.Th scope="col">{t('projects.settings.col_label')}</Table.Th>
                        <Table.Th scope="col">{t('projects.settings.col_approver')}</Table.Th>
                        {!readOnly && <Table.Th scope="col" w={110}>{t('projects.settings.col_move')}</Table.Th>}
                        {!readOnly && (
                          <Table.Th scope="col" w={70} ta="center">
                            {t('projects.settings.col_action')}
                          </Table.Th>
                        )}
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {steps.map((step, index) => (
                        <Table.Tr key={step.id}>
                          <Table.Td>
                            <Group gap="xs" wrap="nowrap" className={settings.controls}>
                              <Badge variant="light" color="gray">
                                {index + 1}
                              </Badge>
                            </Group>
                          </Table.Td>
                          <Table.Td>
                            <TextInput
                              aria-label={`${t('projects.settings.col_label')} ${index + 1}`}
                              placeholder={t('projects.settings.label_placeholder')}
                              maxLength={100}
                              required={!readOnly}
                              error={showValidation && stepErrors[index].label}
                              disabled={readOnly}
                              value={step.label}
                              onChange={(e) => {
                                const value = e.currentTarget.value
                                setSteps((prev) =>
                                  prev.map((item) => (item.id === step.id ? { ...item, label: value } : item))
                                )
                              }}
                            />
                          </Table.Td>
                          <Table.Td>
                            <AppSelect
                              searchable
                              required={!readOnly}
                              error={showValidation && stepErrors[index].userId}
                              openOnFocus={!showValidation || !stepErrors[index].userId}
                              clearable={!readOnly}
                              disabled={readOnly}
                              aria-label={`${t('projects.settings.col_approver')} ${index + 1}`}
                              placeholder={t('projects.settings.approver_placeholder')}
                              data={userOptions}
                              value={step.userId || null}
                              onChange={(val) => {
                                if (busy) return
                                setSteps((prev) =>
                                  prev.map((item) => (item.id === step.id ? { ...item, userId: val ?? '' } : item))
                                )
                              }}
                            />
                          </Table.Td>
                          {!readOnly && (
                            <Table.Td>
                              <Group gap={4} wrap="nowrap" className={settings.controls}>
                                <Tooltip label={t('projects.settings.move_up')}>
                                  <ActionIcon
                                    type="button"
                                    variant="default"
                                    aria-label={t('projects.settings.move_up')}
                                    disabled={index === 0 || hasConflict}
                                    onClick={() => moveStep(index, -1)}
                                  >
                                    <Icon path={mdiArrowUp} size={0.85} aria-hidden="true" />
                                  </ActionIcon>
                                </Tooltip>
                                <Tooltip label={t('projects.settings.move_down')}>
                                  <ActionIcon
                                    type="button"
                                    variant="default"
                                    aria-label={t('projects.settings.move_down')}
                                    disabled={index === steps.length - 1 || hasConflict}
                                    onClick={() => moveStep(index, 1)}
                                  >
                                    <Icon path={mdiArrowDown} size={0.85} aria-hidden="true" />
                                  </ActionIcon>
                                </Tooltip>
                              </Group>
                            </Table.Td>
                          )}
                          {!readOnly && (
                            <Table.Td>
                              <Group justify="center" className={settings.controls}>
                                <RowAction
                                  action="delete"
                                  label={t('projects.settings.delete_step')}
                                  disabled={steps.length <= 2 || hasConflict}
                                  onClick={() => setSteps((prev) => prev.filter((item) => item.id !== step.id))}
                                />
                              </Group>
                            </Table.Td>
                          )}
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </div>
              )}

              {!readOnly && (
                <div>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={steps.length >= 10 || hasConflict}
                    leftSection={<Icon path={mdiPlus} size={0.75} aria-hidden="true" />}
                    onClick={() =>
                      setSteps((prev) => [...prev, { id: `step-${stepSeq++}`, label: '', userId: '' }])
                    }
                  >
                    {t('projects.settings.add_step')}
                  </Button>
                </div>
              )}
            </Stack>

            <Stack gap="sm" className={classes.panel}>
              <Title order={4}>{t('projects.settings.rules_title')}</Title>
              <List type="ordered" spacing="xs" size="sm">
                <List.Item>{t('projects.settings.rule_1')}</List.Item>
                <List.Item>{t('projects.settings.rule_2')}</List.Item>
                <List.Item>{t('projects.settings.rule_3')}</List.Item>
              </List>
              <Group gap={6} c="dimmed">
                <Icon path={mdiInformationOutline} size={0.8} aria-hidden="true" />
                <Text size="xs">{t('projects.settings.rule_4')}</Text>
              </Group>
            </Stack>

            {showValidation && invalidCount && (
              <Alert color="red" role="alert" tabIndex={-1} data-quote-validation>
                {t('projects.settings.validation_count')}
              </Alert>
            )}
            {!readOnly && (
              <FormActions
                onCancel={() => {
                  const resetSteps = toEditableSteps(savedSteps)
                  setSteps(resetSteps)
                  setShowValidation(false)
                  setErrorMsg('')
                }}
                cancelLabel={t('projects.common.reset')}
                cancelDisabled={busy}
                submitLabel={t('projects.settings.save')}
                saving={saving}
                submitDisabled={busy || hasConflict}
              />
            )}
          </Stack>
        </form>
  )
}
