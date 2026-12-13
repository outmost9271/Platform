import { Alert, Badge, Button, Group, Text } from '@mantine/core'
import { mdiAlertCircleOutline, mdiRefresh } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import type { ApprovalStepStatus, ProjectResult, QuoteStatus } from './projectApi'

const resultColors: Record<ProjectResult, string> = {
  open: 'gray',
  won: 'teal',
  lost: 'red',
  invalid: 'gray',
}

const quoteStatusColors: Record<QuoteStatus | 'none', string> = {
  none: 'gray',
  draft: 'orange',
  pending: 'yellow',
  approved: 'teal',
  rejected: 'red',
}

const stepStatusColors: Record<ApprovalStepStatus, string> = {
  waiting: 'gray',
  pending: 'yellow',
  approved: 'teal',
  rejected: 'red',
}

const eventTypeColors: Record<string, string> = {
  create: 'teal',
  basic: 'blue',
  stage: 'cyan',
  advance: 'indigo',
  quote: 'orange',
  submit: 'yellow',
  approval: 'grape',
  complete: 'green',
}

export function ProjectCodeBadge({ code }: { code: string }) {
  return (
    <Badge variant="outline" color="gray" ff="monospace">
      {code}
    </Badge>
  )
}

export function ProjectSource({ leadCode, withLabel }: { leadCode: string | null; withLabel?: boolean }) {
  const { t } = useTranslation()
  return (
    <Group gap={6}>
      <Text size={withLabel ? 'xs' : 'sm'} c={withLabel ? 'dimmed' : undefined}>
        {withLabel && `${t('projects.detail.source_label')}：`}
        {t(leadCode ? 'projects.source.lead' : 'projects.source.sales')}
      </Text>
      {leadCode && <ProjectCodeBadge code={leadCode} />}
    </Group>
  )
}

export function ProjectResultBadge({ result }: { result: ProjectResult }) {
  const { t } = useTranslation()
  return (
    <Badge color={resultColors[result] ?? 'gray'} variant={result === 'open' ? 'outline' : 'light'}>
      {t(`projects.results.${result}`, { defaultValue: result })}
    </Badge>
  )
}

export function QuoteStatusBadge({ status, showScope }: { status: QuoteStatus | 'none'; showScope?: boolean }) {
  const { t } = useTranslation()
  const label = t(`projects.quoteStatus.${status}`, { defaultValue: status })
  return (
    <Badge color={quoteStatusColors[status] ?? 'gray'} variant="light">
      {showScope ? t('projects.approvals.overall_status', { status: label }) : label}
    </Badge>
  )
}

export function PendingApprovalBadge() {
  const { t } = useTranslation()
  return (
    <Badge color="yellow" variant="light">
      {t('projects.approvals.badge_mine')}
    </Badge>
  )
}

export function ApprovalStepBadge({ status }: { status: ApprovalStepStatus }) {
  const { t } = useTranslation()
  return (
    <Badge color={stepStatusColors[status] ?? 'gray'} variant={status === 'waiting' ? 'outline' : 'light'}>
      {t(`projects.quoteStatus.${status}`, { defaultValue: status })}
    </Badge>
  )
}

export function ActivityTypeBadge({ type }: { type: string }) {
  const { t } = useTranslation()
  return (
    <Badge color={eventTypeColors[type] ?? 'gray'} variant="light">
      {t(`projects.detail.history.types.${type}`, { defaultValue: type })}
    </Badge>
  )
}

export function ConflictAlert({
  message,
  onRefresh,
  refreshing,
}: {
  message?: string
  onRefresh: () => void
  refreshing?: boolean
}) {
  const { t } = useTranslation()
  return (
    <Alert
      color="orange"
      role="alert"
      icon={<Icon path={mdiAlertCircleOutline} size={0.9} aria-hidden="true" />}
      title={t('projects.common.conflict_title')}
    >
      <Group justify="space-between" align="center" gap="sm" wrap="wrap">
        <Text size="sm">{message || t('projects.common.conflict_hint')}</Text>
        <Button
          type="button"
          size="xs"
          variant="default"
          loading={refreshing}
          leftSection={<Icon path={mdiRefresh} size={0.75} aria-hidden="true" />}
          onClick={onRefresh}
        >
          {t('projects.common.reload_latest')}
        </Button>
      </Group>
    </Alert>
  )
}
