import { Alert, Badge, Button, Group, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiCheck, mdiContentCopy, mdiPencilOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Empty } from '@Shared/ui/Empty'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { BidReview, useBidChain } from './BidReview'
import { BidSheet, QuoteShortcuts } from './BidSheet'
import { defaultPricing } from '../model/quotePricing'
import { ImportQuote } from './ImportQuote'
import { BidList, type BidListPosition } from './BidList'
import { draftFromSheet, quoteStage, sameDraft, selectBid, validateSheet, type BidDraft } from '../model/bidDraft'
import { useQuoteLabels } from '../model/projectLabels'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { formatMoney } from '@Shared/utils/currency'
import { createConflictReload, isApprovalSettingsChanged, projectsBaseUrl, writeProjects } from '../api/projectApi'
import { getApiErrorMessage, isConflictError, isForbiddenError, isNotFoundError, isUnauthorizedError } from '@Shared/api/httpError'
import type { ProjectDetail, ProjectMetadata, ProjectQuote } from '../api/projectApi'
import styles from './BidDesk.module.css'

interface BidDeskProps {
  meta: ProjectMetadata
  project: ProjectDetail
  quoteId: string | null
  listPosition: BidListPosition | null
  rememberList: (position: BidListPosition) => void
  startEditing: boolean
  backLink: ReactNode
  refresh: ReactNode
  onSelect: (id: string | null) => void
  onChange: (next: ProjectDetail) => void
  onHandled: () => void
  onLock: (locked: boolean) => void
}

type Confirmation = 'delete' | 'withdraw' | 'submit'
type Command = Confirmation | 'create' | 'copy' | 'save' | 'approve' | 'reject'
type Conflict = { version: number; saved: boolean; reloadFailed: boolean }

export default function BidDesk({
  meta, project, quoteId, listPosition, rememberList, startEditing, backLink, refresh, onChange, onSelect, onHandled, onLock,
}: BidDeskProps) {
  const text = useBilingualText()
  const statuses = useQuoteLabels()
  const { quote, active, canEdit, canCreate, canCopy, canWithdraw, canSubmit, decisionStep, missing } = selectBid(project, meta, quoteId)
  const [editorOpen, setEditing] = useState(startEditing)
  const editing = canEdit && editorOpen
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const preview = useBidChain(canEdit, meta)
  const [changes, setChanges] = useState<BidDraft | null>(null)
  const [attempted, setAttempted] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importVersion, setImportVersion] = useState(0)
  const [opinion, setOpinion] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState<Command | 'reload' | null>(null)
  const [confirm, setConfirm] = useState<{ command: Confirmation; approvalVersion: number | null } | null>(null)
  const inFlight = useRef(false)
  const inputVersion = useRef<number | null>(null)
  const approvalVersion = useRef(preview.version)
  const paper = useRef<HTMLDivElement>(null)
  const feedback = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (quoteId !== null) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [quoteId])
  const original = quote ? draftFromSheet(quote) : null
  const draft = editing ? changes ?? original : original
  const report = draft ? validateSheet(draft, text) : null
  const dirty = (editing && changes !== null) || opinion !== ''
  const locked = dirty || importing || Boolean(busy || conflict || confirm)
  const { confirmLeave, commit } = useWorkspaceGuard(dirty, importing || Boolean(busy))
  const notifyLock = useEffectEvent((value: boolean) => onLock(value))
  useLayoutEffect(() => { approvalVersion.current = preview.version }, [preview.version])
  useLayoutEffect(() => { notifyLock(locked) }, [locked])
  useLayoutEffect(() => () => notifyLock(false), [])
  useLayoutEffect(() => {
    if (!busy && (failure || conflict)) feedback.current?.focus()
  }, [busy, failure, conflict])

  const { quotes } = project.content
  const base = `/${project.id}/quotes`
  const path = quote ? `${base}/${encodeURIComponent(quote.id)}` : base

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

  function leaveEditor() {
    confirmLeave(() => {
      resetInput()
      setEditing(false)
    })
  }

  async function reload() {
    if (inFlight.current || !conflict) return
    inFlight.current = true
    setBusy('reload')
    try {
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
    if (isNotFoundError(error)) return text('项目或报价单不存在，请刷新后核对。', 'Project or quote not found. Refresh and check again.')
    return getApiErrorMessage(error, text('未能确认操作结果，请核对后重试。', 'Could not confirm the result. Verify before retrying.'))
  }

  function validateInput() {
    if (report?.input) return true
    setAttempted(true)
    requestAnimationFrame(() => {
      const field = paper.current?.querySelector<HTMLElement>('[data-bid-invalid]')
      field?.focus({ preventScroll: true })
      field?.scrollIntoView({ block: 'center' })
    })
    return false
  }

  function ask(command: Confirmation) {
    if (command === 'submit' && editing && !validateInput()) return
    setConfirm({ command, approvalVersion: preview.version })
  }

  async function run(command: Command) {
    if (inFlight.current || conflict) return
    if ((command === 'create' && !canCreate) || (command === 'copy' && !canCopy)) return
    if (command === 'save' && (!editing || !validateInput())) return
    if (command === 'submit' && (!canSubmit || !preview.ready || preview.version !== confirm?.approvalVersion)) return
    if ((command === 'delete' && !canEdit) || (command === 'withdraw' && !canWithdraw)) return
    const baseVersion = inputVersion.current ?? project.version
    let version = baseVersion
    async function write(url: string, body: object = {}, method: 'put' | 'post' | 'delete' = 'post') {
      const next = await writeProjects<ProjectDetail>(url, { ...body, version }, meta.requestToken, method)
      if (next.id !== project.id || !Number.isSafeInteger(next.version) || next.version <= version ||
        !Array.isArray(next.content?.quotes)) throw new Error('Invalid quote response')
      return next
    }

    inFlight.current = true
    setBusy(command)
    setFailure(null)
    try {
      if (command === 'create' || command === 'copy') {
        const next = await write(command === 'create' ? base : `${path}/copy`)
        const created = next.content.quotes.at(-1)
        if (!created?.id || created.status !== 'draft' || quotes.some((item) => item.id === created.id)) {
          throw new Error('Invalid new quote')
        }
        commit(() => {
          onChange(next)
          onSelect(created.id)
        })
        return
      }
      if (!quote) return
      if (command === 'delete' || command === 'withdraw') {
        const deleting = command === 'delete'
        const next = deleting ? await write(path, {}, 'delete') : await write(`${path}/withdraw`)
        const result = next.content.quotes.find((item) => item.id === quote.id)
        if (deleting ? !!result : result?.status !== 'withdrawn') throw new Error('Invalid quote status')
        commit(() => {
          resetInput()
          setEditing(false)
          onChange(next)
          if (deleting) onSelect(null)
        })
        success(deleting ? text('报价单已删除', 'Quote deleted') : text('报价单已撤回', 'Quote withdrawn'))
        return
      }
      if (command === 'save' || command === 'submit') {
        if (editing) {
          if (!report?.input) return
          const saved = await write(path, report.input, 'put')
          const savedQuote = saved.content.quotes.find((item) => item.id === quote.id)
          if (savedQuote?.status !== 'draft') throw new Error('Invalid draft')
          version = saved.version
          resetInput()
          onChange(saved)
          if (command === 'save') {
            success(text('报价已保存', 'Quote saved'))
            return
          }
          // Do not silently submit after a settings refresh or a change in the confirmed amount.
          if (approvalVersion.current !== preview.version || savedQuote.total !== report.total || savedQuote.costTotal !== report.costTotal ||
            !selectBid(saved, meta, quote.id).canSubmit) {
            setFailure(text('报价已保存。请核对报价和审批链后重新提交。', 'Quote saved. Check the quote and reviewers before submitting again.'))
            return
          }
        }
        const submitted = await write(`${path}/submit`, { approvalVersion: preview.version })
        commit(() => {
          setEditing(false)
          onChange(submitted)
        })
        success(text('报价已提交审批', 'Quote submitted for approval'))
        return
      }
      if (decisionStep === null) return
      const next = await write(`${path}/decision`, { step: decisionStep, approve: command === 'approve', opinion })
      commit(() => {
        resetInput()
        onChange(next)
        onHandled()
      })
      success(text('审批决定已记录', 'Decision recorded'))
    } catch (error) {
      const saved = command === 'submit' && version !== baseVersion
      if (command === 'submit' && (saved || !editing) && isApprovalSettingsChanged(error)) {
        preview.chain.retry()
        setFailure(text('报价已保存，审批路线已更新。请核对最新审批预览后重新提交。',
          'Quote saved. The approval route changed. Check the latest preview and submit again.'))
      } else if (isConflictError(error)) {
        setConflict({ version, saved, reloadFailed: false })
      } else {
        const prefix = saved ? text('报价已保存，提交审批未完成。', 'Quote saved. Submission not confirmed. ') : ''
        setFailure(prefix + failureMessage(error))
      }
    } finally {
      inFlight.current = false
      setBusy(null)
      setConfirm(null)
    }
  }

  function guidance() {
    if (canEdit && project.stage !== quoteStage) return text('仅在引导采购阶段可提交审批。', 'Submit quotes only at procurement guidance.')
    if (canEdit && active) return active.status === 'approved'
      ? text(`${active.code} 已通过，须由原提交人撤回后才能提交其他报价单。`, `${active.code} is approved. Its submitter must withdraw it before another submission.`)
      : text(`${active.code} 正在审批，暂不能提交其他报价单。`, `${active.code} is in review. No other quote can be submitted yet.`)
    if (quote?.status === 'approved' && project.result === 'open') return project.stage > quoteStage
      ? text('如需更换报价单，请先退回引导采购阶段，再由原提交人撤回。', 'To replace this quote, move back to procurement guidance. Only its submitter can withdraw it.')
      : text('仅原提交人可在引导采购阶段撤回已通过的报价单。', 'Only the original submitter can withdraw an approved quote at procurement guidance.')
    if (canCopy && (quote?.status === 'rejected' || quote?.status === 'withdrawn')) {
      return text('该单已结束。如需重新提交，请复制报价后编辑新单。', 'This review has ended. Copy the quote to prepare a new submission.')
    }
    return null
  }

  const hint = guidance()
  const showSubmit = canSubmit && quote && (editing || quote.lines.length > 0)
  const submitLabel = text('提交审批', 'Submit for approval')
  const saveLabel = text('保存报价', 'Save quote')
  const create = canCreate && <Button type="button" h="var(--app-toolbar-field-size)"
    disabled={Boolean(conflict) || dirty} loading={busy === 'create'} onClick={() => { void run('create') }}
    leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />}>{text('新建报价', 'Create quote')}</Button>

  return (
    <div className={styles.desk} aria-busy={Boolean(busy)} inert={Boolean(busy)}>
      <Stack gap="md">
        {(conflict || failure) && (
          <div ref={feedback} tabIndex={-1}>
            {conflict ? (
              <Alert color="orange" role="alert" title={text('项目已更新', 'Project changed')}>
                <Group justify="space-between">
                  <Stack gap={4}>
                    {conflict.saved && <Text size="sm">{text('报价已保存，提交审批未完成。', 'Quote saved. Submission not completed.')}</Text>}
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
        {!quote && !missing ? <BidList quotes={quotes} create={create} position={listPosition} remember={rememberList} /> : <>
          <Stack gap="lg" ref={paper} className={styles.paper} role="region" aria-label={text('报价单', 'Quotation')}>
            <WorkspaceToolbar className={styles.toolbar} actions={<>
              {refresh}
              {!editing && canEdit && <Button type="button" variant="subtle" color="red" aria-haspopup="dialog" h="var(--app-toolbar-field-size)"
                disabled={Boolean(conflict)} onClick={() => ask('delete')}>{text('删除报价', 'Delete quote')}</Button>}
              {canWithdraw && <Button type="button" variant="outline" color="orange" aria-haspopup="dialog" h="var(--app-toolbar-field-size)"
                disabled={Boolean(conflict)} onClick={() => ask('withdraw')}>{text('撤回报价', 'Withdraw quote')}</Button>}
              {!editing && canCopy && <Button type="button" variant="default" h="var(--app-toolbar-field-size)" loading={busy === 'copy'}
                leftSection={<Icon path={mdiContentCopy} size={0.8} aria-hidden />} disabled={Boolean(conflict) || dirty}
                onClick={() => { void run('copy') }}>{text('复制报价', 'Copy quote')}</Button>}
              {!editing && canEdit && <Button type="button" h="var(--app-toolbar-field-size)"
                leftSection={<Icon path={mdiPencilOutline} size={0.85} aria-hidden />} disabled={Boolean(conflict)}
                onClick={() => setEditing(true)}>{text('编辑报价', 'Edit quote')}</Button>}
            </>}>
              {backLink}
              <Title order={1} fz="1.5rem">{text('报价单', 'Quote')}{quote && ` ${quote.code}`}</Title>
              {quote && <Badge size="lg" variant="light" color={statuses[quote.status][1]}>{statuses[quote.status][0]}</Badge>}
              {dirty && <Badge color="orange">{text('未保存', 'Unsaved')}</Badge>}
              {quote && <QuoteShortcuts />}
            </WorkspaceToolbar>
            {quote && draft && report ? <BidSheet key={importVersion} project={project} quote={quote} draft={draft} report={report}
              attempted={attempted} change={editing ? updateDraft : undefined}
              onImport={editing && !conflict ? () => setImporting(true) : undefined} />
              : <Empty appearance="panel" title={text('未找到指定报价单', 'Quote not found')} />}
          </Stack>
          {hint && <Text size="sm" c="dimmed">{hint}</Text>}
          {quote && (quote.status !== 'draft' || canEdit) && <BidReview key={project.version} meta={meta} quote={quote} preview={preview}
            decision={decisionStep !== null ? {
              step: decisionStep, opinion, change: updateOpinion, locked: Boolean(conflict),
              decide: (approve) => { void run(approve ? 'approve' : 'reject') },
              pending: busy === 'approve' || busy === 'reject' ? busy : null,
            } : undefined} />}
          {(editing || showSubmit) && <Group className={styles.commands} justify="flex-end">
            {editing && <Button type="button" variant="light" onClick={() => {
              const missing = draft?.lines.find(line => !line.category)
              if (missing) {
                const select = paper.current?.querySelector<HTMLInputElement>(`[data-category-key="${missing.groupKey}"]`)
                select?.focus({ preventScroll: true })
                select?.scrollIntoView({ block: 'center' })
                return
              }
              const target = document.getElementById('quote-pricing')
              target?.scrollIntoView({ block: 'start' })
              target?.querySelector<HTMLInputElement>('input[inputmode="decimal"]')?.focus({ preventScroll: true })
            }}>{text('修改价格', 'Edit pricing')}</Button>}
            {draft && report && <Group gap="md" me="auto" className={styles.totals}>
              <div><Text size="xs" c="dimmed">{text('采购成本', 'Purchase cost')}</Text>
                <strong>{report.costTotal === null ? '—' : formatMoney(report.costTotal)}</strong></div>
              <div><Text size="xs" c="dimmed">{text('含税报价', 'Quote incl. tax')}</Text>
                <strong className={styles.sale}>{report.total === null ? '—' : formatMoney(report.total)}</strong></div>
              <div data-loss={report.profit && report.profit.amount < 0}><Text size="xs" c="dimmed">{text('实际毛利率', 'Actual margin')}</Text>
                <strong>{report.profit?.margin ?? '—'}</strong></div>
            </Group>}
            {editing ? <FormActions cancelLabel={text('退出编辑', 'Exit editor')} onCancel={leaveEditor}
              secondaryAction={showSubmit && <Button type="button" variant="default" disabled={Boolean(conflict)}
                onClick={() => { void run('save') }} loading={busy === 'save'}>{saveLabel}</Button>}
              submitLabel={showSubmit ? submitLabel : saveLabel} submitDisabled={Boolean(conflict) || Boolean(showSubmit && !preview.ready)}
              onSubmitClick={() => { if (showSubmit) ask('submit'); else void run('save') }} saving={busy === (showSubmit ? 'submit' : 'save')} />
              : <Button type="button" aria-haspopup="dialog" onClick={() => ask('submit')} loading={busy === 'submit'}
                disabled={!preview.ready || Boolean(conflict)}>{submitLabel}</Button>}
          </Group>}
        </>}
      </Stack>
      {importing && editing && quote && draft && <ImportQuote replacing={dirty || quote.lines.length > 0} onClose={() => setImporting(false)}
        onImport={lines => {
          updateDraft({ ...draft, lines, pricing: defaultPricing() })
          setImportVersion(value => value + 1)
          setAttempted(false)
          setFailure(null)
          setEditing(true)
          setImporting(false)
        }} />}
      {confirm && quote && <BidConfirmation command={confirm.command} quote={quote} draftTotal={report?.total}
        route={preview.version === confirm.approvalVersion && preview.ready ? preview.chain.route?.name : undefined}
        dirty={dirty} busy={Boolean(busy)} cancel={() => setConfirm(null)} proceed={() => { void run(confirm.command) }} />}
    </div>
  )
}

function BidConfirmation({ command, quote, draftTotal, route, dirty, busy, cancel, proceed }: {
  command: Confirmation; quote: ProjectQuote; draftTotal?: number | null; route?: string
  dirty: boolean; busy: boolean; cancel: () => void; proceed: () => void
}) {
  const text = useBilingualText()
  const submit = command === 'submit'
  const deleting = command === 'delete'
  const stale = submit && !route
  const title = submit ? text('提交报价审批？', 'Submit for approval?')
    : deleting ? text('删除报价单？', 'Delete quote?') : text('撤回报价单？', 'Withdraw quote?')
  const label = submit ? text('确认提交', 'Confirm submission')
    : deleting ? text('确认删除', 'Delete') : text('确认撤回', 'Withdraw')
  const description = submit
    ? text(`将按「${route}」审批。提交后不能编辑或删除。该单审批中或已通过时，不能提交其他报价单。`,
      `Review route: ${route}. This quote will be locked. Pending or approved quotes block other submissions.`)
    : deleting ? text('删除后无法恢复。', 'This cannot be undone.')
    : quote.status === 'approved' ? text('撤回后项目不再引用该单，须有其他报价单通过审批才能继续推进或完结。',
      'The project will require another approved quote before it can advance or close.')
    : text('撤回将终止审批，保留已有审批记录。该单不能再次提交。',
      'Withdrawal ends the review and keeps its history. This quote cannot be resubmitted.')

  return <DraggableModal opened appearance="compact" size="md" busy={busy} withCloseButton={!busy}
    onClose={() => { if (!busy) cancel() }} title={title}>
    <Stack gap="md">
      <Text fw={600}>{quote.code} · {formatMoney(submit ? draftTotal ?? quote.total : quote.total)}</Text>
      {stale ? <Alert color="orange" role="alert">{text('审批路线已失效，请取消并核对最新预览。', 'Cancel and check the latest approval preview.')}</Alert>
        : <Text size="sm" className={styles.prose}>{description}</Text>}
      {!submit && dirty && <Text size="sm" c="red">{text('未保存的修改将丢失。', 'Unsaved changes will be lost.')}</Text>}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={cancel} cancelDisabled={busy}
        submitLabel={label} submitColor={submit ? undefined : deleting ? 'red' : 'orange'} submitDisabled={stale}
        saving={busy} onSubmitClick={proceed} />
    </Stack>
  </DraggableModal>
}
