import { Alert, Badge, Button, Group, Loader, Stack, Text, Textarea, Title } from '@mantine/core'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import useSWR from 'swr'
import { Empty } from '@Shared/ui/Empty'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { approvalChainState, type ApprovalChain } from '../model/approvalChain'
import { opinionError, submissionIssue } from '../model/bidDraft'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { usePermission } from '@App/session/useUser'
import { approvalSettingsKey, loadProjectsData } from '../api/projectApi'
import { formatDateTime } from '@Shared/utils/businessDate'
import { resolveUserName } from '../model/projectLabels'
import type { ApprovalConfiguration, ApprovalStepStatus, ProjectMetadata, ProjectQuote } from '../api/projectApi'
import styles from './BidDesk.module.css'

export function useBidChain(enabled: boolean, meta: ProjectMetadata) {
  const text = useBilingualText()
  const { data, error, isValidating, mutate } = useSWR<ApprovalConfiguration>(
    enabled ? approvalSettingsKey(meta) : null, ([url]: readonly [string, string, boolean]) => loadProjectsData<ApprovalConfiguration>(url),
    { revalidateOnMount: true, shouldRetryOnError: false, keepPreviousData: false }
  )
  const state = approvalChainState(data, error, isValidating, meta.userId)
  const chain: ApprovalChain = { ...state, retrying: isValidating, retry: () => { void mutate() } }
  const issue = chain.status === 'ready' ? submissionIssue(chain.route, meta, text) : null
  const version = chain.status === 'ready' && !issue ? chain.version : null
  return { chain, issue, version, ready: version !== null }
}

type Preview = ReturnType<typeof useBidChain>

function ApprovalPreview({ preview, meta }: { preview: Preview; meta: ProjectMetadata }) {
  const text = useBilingualText()
  const { chain, issue } = preview
  const { localAdminId } = usePermission()
  const canConfigure = meta.isAdmin && localAdminId === meta.userId
  const retryLabel = text('重新读取审批链', 'Reload reviewers')
  if (chain.status === 'pending') {
    return (
      <PendingRegion minHeight={120}>
        <Group gap="xs" role="status">
          <Loader size="xs" />
          <Text size="sm">{text('正在读取审批链…', 'Loading reviewers…')}</Text>
        </Group>
      </PendingRegion>
    )
  }
  if (chain.status === 'failed') {
    return (
      <RetryNotice retryLabel={retryLabel} onRetry={chain.retry} loading={chain.retrying}>
        {text('审批链读取失败，暂不能提交审批。', 'Could not load reviewers. Submission is unavailable.')}
      </RetryNotice>
    )
  }
  if (!chain.route) {
    return (
      <Empty appearance="compact" description={canConfigure
        ? text('提交前需配置至少一级审批。', 'Set up at least one approval level before submitting.')
        : text('尚未配置审批链，请联系管理员设置至少一级审批。', 'Ask an administrator to configure at least one approval level.')}
        action={<Group gap="xs" justify="center">
          {canConfigure && <Button component={Link} to="/projects/settings" variant="light">{text('去审批设置', 'Set up approvals')}</Button>}
          <Button type="button" variant="default" onClick={chain.retry}>{retryLabel}</Button>
        </Group>} />
    )
  }
  return (
    <Stack gap="sm">
      <Group gap="xs">
        <Text size="sm" fw={600}>{chain.route.name}</Text>
        <Badge variant="light">{chain.assigned ? text('用户指定', 'Assigned') : text('全局默认', 'Global default')}</Badge>
        <Button type="button" variant="subtle" size="xs" onClick={chain.retry} loading={chain.retrying}>{retryLabel}</Button>
      </Group>
      {chain.status === 'refreshing' && <Text size="sm" role="status">{text('正在核对审批链…', 'Verifying reviewers…')}</Text>}
      <ol className={styles.timeline}>
        {chain.route.steps.map((step, index) => (
          <li key={step.userId}>
            <Group className={styles.step} gap="xs" wrap="nowrap" align="flex-start">
              <Badge circle size="lg" variant="light" className={styles.ordinal}>{index + 1}</Badge>
              <Text size="sm" fw={600}>{step.label}</Text>
            </Group>
            <Text size="sm" className={styles.secondary}>
              {resolveUserName(meta.users, step.userId, text('账号不可用', 'Unavailable'))}
              {step.userId === meta.userId && text('（我）', ' (me)')}
            </Text>
          </li>
        ))}
      </ol>
      {issue && <Alert color="orange" role="alert">{issue}</Alert>}
    </Stack>
  )
}

function ApprovalHistory({ quote, userId }: { quote: ProjectQuote; userId: string }) {
  const text = useBilingualText()
  const labels: Record<ApprovalStepStatus, string> = {
    approved: text('已通过', 'Approved'),
    rejected: text('已驳回', 'Rejected'),
    pending: text('待审批', 'Pending'),
    waiting: text('等待中', 'Waiting'),
    skipped: text('未执行', 'Skipped'),
  }
  const colors = { approved: 'teal', rejected: 'red', pending: undefined, waiting: 'gray', skipped: 'gray' }
  return (
    <ol className={styles.timeline}>
      {quote.steps.map((step, index) => (
        <li key={step.userId} aria-current={step.status === 'pending' ? 'step' : undefined}>
          <Group className={styles.step} gap="xs" wrap="nowrap" align="flex-start">
            <Badge circle size="lg" variant="light" className={styles.ordinal}>{index + 1}</Badge>
            <Text size="sm" fw={600}>{step.label}</Text>
            <Badge size="lg" color={colors[step.status]} variant="light">{labels[step.status]}</Badge>
          </Group>
          <Text size="sm" mt={3}>
            {step.userName}{step.userId === userId && text('（我）', ' (me)')}
          </Text>
          {step.decidedAt != null && (
            <>
              <Text size="xs" className={styles.secondary} mt={2}>{formatDateTime(step.decidedAt)}</Text>
              <Text size="sm" mt={6} className={styles.prose}>{step.opinion || text('未填写意见', 'No comment')}</Text>
            </>
          )}
        </li>
      ))}
    </ol>
  )
}

interface DecisionProps {
  step: number
  opinion: string
  change: (value: string) => void
  decide: (approve: boolean) => void
  pending: 'approve' | 'reject' | null
  locked: boolean
}

function Decision({ step, opinion, change, decide, pending, locked }: DecisionProps) {
  const text = useBilingualText()
  const input = useRef<HTMLTextAreaElement>(null)
  const [rejecting, setRejecting] = useState(false)
  function submit(approve: boolean) {
    setRejecting(!approve)
    if (opinionError(opinion, approve, text)) {
      input.current?.focus()
      return
    }
    decide(approve)
  }
  return (
    <Stack className={styles.actionArea} gap="sm">
      <Title order={3} fz="var(--app-section-title-size)">{text(`第 ${step + 1} 级 · 待我审批`, `Level ${step + 1} · My decision`)}</Title>
      <Textarea ref={input} label={text('审批意见', 'Review comments')} autosize minRows={3} maxRows={10}
        value={opinion} onChange={(event) => change(event.currentTarget.value)}
        error={opinionError(opinion, !rejecting, text)}
        description={text('通过时选填。驳回将结束该单审批，须说明修改要求。',
          'Optional for approval. Rejection ends this review and requires a reason.')} />
      <Group justify="space-between" gap="xs">
        <Text size="xs" className={styles.secondary}>{opinion.length} / 2000</Text>
        <Group gap="xs">
          <Button type="button" variant="outline" color="red" onClick={() => submit(false)}
            disabled={locked} loading={pending === 'reject'}>{text('驳回', 'Reject')}</Button>
          <Button type="button" onClick={() => submit(true)} disabled={locked} loading={pending === 'approve'}>
            {text('通过', 'Approve')}
          </Button>
        </Group>
      </Group>
    </Stack>
  )
}

interface ReviewProps {
  meta: ProjectMetadata
  quote: ProjectQuote
  preview: Preview
  decision?: DecisionProps
}

export function BidReview({ meta, quote, preview, decision }: ReviewProps) {
  const text = useBilingualText()
  const draft = quote.status === 'draft'
  const title = draft ? text('审批预览', 'Reviewers') : text('审批轨迹', 'Approval history')
  return (
    <section className={styles.review} aria-label={title}>
      <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
      <Stack gap="md">
        {draft ? <ApprovalPreview preview={preview} meta={meta} /> : (
          <Stack gap="sm">
            {quote.approvalRouteName && <Text size="sm" fw={600}>{quote.approvalRouteName}</Text>}
            <ApprovalHistory quote={quote} userId={meta.userId} />
            {quote.status === 'withdrawn' && <Stack gap={2} className={styles.actionArea}>
              <Text size="sm" fw={600}>{text('撤回人', 'Withdrawn by')} · {quote.withdrawnByName}</Text>
              <Text size="xs" className={styles.secondary}>{formatDateTime(quote.withdrawnAt)}</Text>
            </Stack>}
          </Stack>
        )}
        {decision && <Decision {...decision} />}
      </Stack>
    </section>
  )
}
