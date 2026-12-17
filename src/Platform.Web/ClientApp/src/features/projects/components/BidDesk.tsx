import { Alert, Badge, Button, Group, Stack, Text, Title } from '@mantine/core'
import { useModals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { mdiCheck, mdiPencilOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Empty } from '@Components/Empty'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { BidReview, useBidChain } from './BidReview'
import { BidSheet } from './BidSheet'
import { draftFromQuote, sameDraft, selectBid, validateBid, type BidDraft } from '../model/bidDraft'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { createConflictReload, isApprovalSettingsChanged, projectsBaseUrl, writeProjects } from '../api/projectApi'
import { getApiErrorMessage, isConflictError, isForbiddenError, isNotFoundError, isUnauthorizedError } from '@Shared/api/httpError'
import type { ProjectDetail, ProjectMetadata, QuoteStatus } from '../api/projectApi'
import styles from './BidDesk.module.css'

interface BidDeskProps {
  meta: ProjectMetadata
  project: ProjectDetail
  revision: string | null
  onRevision: (revision: number) => void
  onChange: (next: ProjectDetail) => void
  onHandled: () => void
  onLock: (locked: boolean) => void
}

type Command = 'revise' | 'save' | 'submit' | 'approve' | 'reject'
type Conflict = { version: number; saved: boolean; reloadFailed: boolean }

export default function BidDesk(props: BidDeskProps) {
  return <BidSession key={`${props.meta.userId}:${props.project.id}`} {...props} />
}

// A round owns its input. The write lock belongs to the project, even while browsing another round.
function BidSession(props: BidDeskProps) {
  const view = selectBid(props.project, props.meta, props.revision)
  const [editing, setEditing] = useState<number | null>(null)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  return (
    <BidRound key={view.quote?.revision ?? 'empty'} {...props} view={view}
      editing={view.canEdit && editing === view.quote?.revision} setEditing={setEditing}
      conflict={conflict} setConflict={setConflict} />
  )
}

interface RoundProps extends BidDeskProps {
  view: ReturnType<typeof selectBid>
  editing: boolean
  setEditing: (revision: number | null) => void
  conflict: Conflict | null
  setConflict: (conflict: Conflict | null) => void
}

function BidRound({
  meta, project, onChange, onRevision, onHandled, onLock, view, editing, setEditing, conflict, setConflict,
}: RoundProps) {
  const text = useBilingualText()
  const modals = useModals()
  const { quote, canEdit, canRevise, decisionStep, historical, missing } = view
  const preview = useBidChain(quote?.status === 'draft', meta)
  const [changes, setChanges] = useState<BidDraft | null>(null)
  const [attempted, setAttempted] = useState(false)
  const [opinion, setOpinion] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState<Command | 'reload' | null>(null)
  const inFlight = useRef(false)
  const inputVersion = useRef<number | null>(null)
  const approvalVersion = useRef(preview.version)
  const paper = useRef<HTMLDivElement>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const original = editing && quote ? draftFromQuote(quote) : null
  const draft = original && (changes ?? original)
  const report = draft ? validateBid(draft, text) : null
  const dirty = (editing && changes !== null) || opinion !== ''
  const locked = dirty || Boolean(busy || conflict)
  const { confirmLeave, commit } = useWorkspaceGuard(dirty, Boolean(busy))
  const notifyLock = useEffectEvent((value: boolean) => onLock(value))
  useLayoutEffect(() => { approvalVersion.current = preview.version }, [preview.version])
  useLayoutEffect(() => { notifyLock(locked) }, [locked])
  useLayoutEffect(() => () => notifyLock(false), [])
  useLayoutEffect(() => {
    if (!busy && (failure || conflict)) feedback.current?.focus()
  }, [busy, failure, conflict])

  const status: Record<QuoteStatus, string> = {
    draft: text('草稿', 'Draft'), pending: text('审批中', 'In review'),
    approved: text('已通过', 'Approved'), rejected: text('已驳回', 'Rejected'),
  }
  const colors = { draft: 'gray', pending: 'blue', approved: 'teal', rejected: 'red' }
  const quotes = project.content.quotes
  const path = `/${project.id}/quote`

  // A refresh already in flight when typing began must not lend its newer version to older input.
  function updateDraft(next: BidDraft) {
    const reverted = original && sameDraft(next, original)
    inputVersion.current = reverted ? null : inputVersion.current ?? project.version
    setChanges(reverted ? null : next)
  }

  function updateOpinion(value: string) {
    inputVersion.current = value ? inputVersion.current ?? project.version : null
    setOpinion(value)
  }

  function resetInput() {
    inputVersion.current = null
    setChanges(null)
    setAttempted(false)
    setOpinion('')
    setFailure(null)
  }

  function success(message: string) {
    notifications.show({ color: 'teal', message, icon: <Icon path={mdiCheck} size={0.85} aria-hidden="true" /> })
  }

  function leaveEditor(next?: number) {
    if (inFlight.current) return
    confirmLeave(() => {
      resetInput()
      setEditing(null)
      if (next !== undefined) onRevision(next)
    })
  }

  async function reload() {
    if (inFlight.current || !conflict) return
    inFlight.current = true
    setBusy('reload')
    try {
      // The parent owns the project cache. Publish only after the direct read passes the identity/version checks.
      const read = createConflictReload<ProjectDetail>(`${projectsBaseUrl}/${project.id}`, project, async () => undefined)
      const latest = await read(conflict.version)
      if (!latest || !Array.isArray(latest.content?.quotes)) {
        setConflict({ ...conflict, reloadFailed: true })
        return
      }
      commit(() => {
        resetInput()
        setConflict(null)
        onChange(latest)
      })
      success(text('已读取最新项目，请核对后再操作。', 'Project reloaded. Review the latest data before continuing.'))
    } finally {
      inFlight.current = false
      setBusy(null)
    }
  }

  function failureMessage(error: unknown) {
    if (isUnauthorizedError(error)) return text('登录已失效，请重新登录。', 'Your session expired. Sign in again.')
    if (isForbiddenError(error)) return text('当前账号无权执行此操作。', 'You no longer have permission for this action.')
    if (isNotFoundError(error)) return text('项目不存在或已不可用。', 'The project is no longer available.')
    return getApiErrorMessage(error, text('未能确认操作结果，请核对后重试。', 'Could not confirm the result. Verify before retrying.'))
  }

  async function run(command: Command) {
    if (inFlight.current || conflict) return
    if (command === 'revise' && !canRevise) return
    if (command === 'submit' && !preview.ready) return
    const baseVersion = inputVersion.current ?? project.version
    let version = baseVersion
    async function write(suffix: string, body: object = {}, method: 'put' | 'post' = 'post') {
      const next = await writeProjects<ProjectDetail>(`${path}${suffix}`, { ...body, version }, meta.requestToken, method)
      if (next.id !== project.id || !Number.isSafeInteger(next.version) || next.version <= version ||
        !Array.isArray(next.content?.quotes)) throw new Error('Invalid quote response')
      return next
    }

    inFlight.current = true
    setBusy(command)
    setFailure(null)
    try {
      if (command === 'revise') {
        const next = await write('/revise')
        const created = next.content.quotes.at(-1)
        if (created?.status !== 'draft' || !Number.isSafeInteger(created.revision) ||
          created.revision <= (quote?.revision ?? 0)) throw new Error('Invalid new revision')
        commit(() => {
          setEditing(created.revision)
          onChange(next)
          onRevision(created.revision)
        })
        return
      }
      if (command === 'save' || command === 'submit') {
        if (!editing) return
        if (!report?.input) {
          setAttempted(true)
          requestAnimationFrame(() => paper.current?.querySelector<HTMLElement>('[data-bid-invalid]')?.focus())
          return
        }
        const saved = await write('', report.input, 'put')
        const savedQuote = saved.content.quotes.at(-1)
        if (savedQuote?.status !== 'draft' || savedQuote.revision !== quote?.revision) throw new Error('Invalid draft')
        version = saved.version
        resetInput()
        onChange(saved)
        if (command === 'save') {
          success(text('报价草稿已保存', 'Draft saved'))
          return
        }
        // A focus revalidation may have invalidated the preview while the save request was in flight.
        if (preview.version === null || approvalVersion.current !== preview.version) {
          setFailure(text('草稿已保存。请核对审批链后重新提交。', 'Draft saved. Verify the reviewers before submitting again.'))
          return
        }
        const submitted = await write('/submit', { approvalVersion: preview.version })
        commit(() => {
          setEditing(null)
          onChange(submitted)
        })
        success(text('报价已提交审批', 'Quote submitted for approval'))
        return
      }
      if (!quote || decisionStep === null) return
      const next = await write('/decision', {
        revision: quote.revision, step: decisionStep, approve: command === 'approve', opinion,
      })
      commit(() => {
        resetInput()
        onChange(next)
        onHandled()
      })
      success(text('审批决定已记录', 'Decision recorded'))
    } catch (error) {
      const saved = command === 'submit' && version !== baseVersion
      if (saved && isApprovalSettingsChanged(error)) {
        preview.chain.retry()
        setFailure(text('草稿已保存，审批路线已更新。请核对最新审批预览后重新提交。',
          'Draft saved. The approval route changed. Check the latest preview and submit again.'))
      } else if (isConflictError(error)) {
        setConflict({ version, saved, reloadFailed: false })
      } else {
        const prefix = saved ? text('草稿已保存，提交审批未完成。', 'Draft saved. Submission not confirmed. ') : ''
        setFailure(prefix + failureMessage(error))
      }
    } finally {
      inFlight.current = false
      setBusy(null)
    }
  }

  function revise() {
    if (quote?.status !== 'approved') {
      void run('revise')
      return
    }
    modals.openConfirmModal({
      title: text('修订已通过的报价？', 'Revise the approved quote?'),
      children: <Text size="sm">{text('新草稿会保留明细与说明。原审批记录仍可查阅，但项目须等新一轮审批全部通过后才能完结。',
        'Items and notes will be copied. The approval remains on record, but completion will require approval of the new round.')}</Text>,
      labels: { cancel: text('取消', 'Cancel'), confirm: text('创建新草稿', 'Create new draft') },
      confirmProps: { color: 'orange' },
      onConfirm: () => { void run('revise') },
    })
  }

  return (
    <div className={styles.desk} aria-busy={Boolean(busy)} inert={Boolean(busy)}>
      <Stack gap="md">
        {(conflict || failure) && (
          <div ref={feedback} tabIndex={-1}>
            {conflict ? (
              <Alert color="orange" role="alert" title={text('项目已更新', 'Project changed')}>
                <Group justify="space-between">
                  <Stack gap={4}>
                    {conflict.saved && <Text size="sm">{text('草稿已保存，提交审批未完成。', 'Draft saved. Submission not completed.')}</Text>}
                    <Text size="sm">{text('当前输入已保留。刷新成功后将替换本地输入，请核对后重新提交。',
                      'Your input is preserved until a successful reload. Review the new data before resubmitting.')}</Text>
                    {conflict.reloadFailed && <Text size="sm" c="red">{text('未能读取更新后的项目，请重试。',
                      'Could not retrieve a newer version of this project. Try again.')}</Text>}
                  </Stack>
                  <Button type="button" variant="default" onClick={reload} loading={busy === 'reload'}>
                    {text('刷新最新数据', 'Reload latest data')}
                  </Button>
                </Group>
              </Alert>
            ) : <Alert color="red" role="alert">{failure}</Alert>}
          </div>
        )}
        <div className={styles.layout}>
          <Stack gap="md" ref={paper} miw={0} role="region" aria-label={text('报价单', 'Quotation')}>
            <Group justify="space-between" gap="sm" mih={40}>
              <Group gap="sm">
                <Title order={3}>{text('报价单', 'Quotation')}</Title>
                {quote && <Badge variant="light" color={colors[quote.status]}>{status[quote.status]}</Badge>}
                {historical && <Text size="sm" c="dimmed">{text('历史轮次 · 只读', 'History · Read only')}</Text>}
                {dirty && <Text size="sm" c="dimmed">{text('未保存', 'Unsaved')}</Text>}
              </Group>
              <Group gap="xs">
                {!!quotes.length && (
                  <AppSelect appearance="toolbar" aria-label={text('报价轮次', 'Quote revision')} w="14rem"
                    value={quote ? String(quote.revision) : null} allowDeselect={false}
                    placeholder={text('选择报价轮次', 'Choose a revision')}
                    data={quotes.slice().reverse().map((item, i) => ({
                      value: String(item.revision),
                      label: `R${item.revision} · ${status[item.status]}${i === 0 ? text('（最新）', ' (latest)') : ''}`,
                    }))}
                    onChange={(value) => {
                      if (value && Number(value) !== quote?.revision) leaveEditor(Number(value))
                    }} />
                )}
                {quote && canEdit && !editing && (
                  <Button type="button" h={40} leftSection={<Icon path={mdiPencilOutline} size={0.8} aria-hidden="true" />}
                    disabled={Boolean(conflict)} onClick={() => setEditing(quote.revision)}>{text('编辑报价', 'Edit quote')}</Button>
                )}
                {quote && canRevise && (
                  <Button type="button" h={40} variant="outline" disabled={Boolean(conflict)} onClick={revise}
                    loading={busy === 'revise'}>{text('修订报价', 'Revise quote')}</Button>
                )}
              </Group>
            </Group>
            {quote ? (
              <>
                <BidSheet meta={meta} project={project} quote={quote}
                  editor={draft && report ? { draft, report, attempted, change: updateDraft } : undefined} />
                {editing && (
                  <FormActions cancelLabel={text('退出编辑', 'Exit editor')} onCancel={() => leaveEditor()}
                    submitLabel={text('保存草稿', 'Save draft')} submitDisabled={Boolean(conflict)}
                    onSubmitClick={() => { void run('save') }} saving={busy === 'save'} />
                )}
              </>
            ) : missing ? (
              <Empty appearance="panel" title={text('未找到指定报价轮次', 'Quote revision not found')} />
            ) : (
              <Empty appearance="panel" title={text('暂无报价', 'No quote yet')}
                description={project.stage < 5 ? text('进入制定投标策略阶段后才能编制报价。',
                  'Quotes can be prepared at the bidding strategy stage.') : undefined}
                action={canRevise && (
                  <Button type="button" disabled={Boolean(conflict)} loading={busy === 'revise'} onClick={revise}
                    leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}>{text('新建报价', 'Create quote')}</Button>
                )} />
            )}
          </Stack>
          {quote && (
            <BidReview key={project.version} meta={meta} quote={quote} preview={preview} author={canEdit}
              submission={editing ? {
                run: () => { void run('submit') }, pending: busy === 'submit', locked: Boolean(conflict),
              } : undefined}
              decision={decisionStep !== null ? {
                step: decisionStep, opinion, change: updateOpinion, locked: Boolean(conflict),
                decide: (approve) => { void run(approve ? 'approve' : 'reject') },
                pending: busy === 'approve' || busy === 'reject' ? busy : null,
              } : undefined} />
          )}
        </div>
      </Stack>
    </div>
  )
}
