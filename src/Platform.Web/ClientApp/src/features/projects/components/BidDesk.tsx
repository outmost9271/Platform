import { Alert, Badge, Button, Group, Menu, Stack, Text, Title, Tooltip } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiCheck, mdiChevronDown, mdiContentCopy, mdiContentSaveOutline, mdiDownloadOutline, mdiInformationOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Empty } from '@Shared/ui/Empty'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { BidReview, useBidChain } from './BidReview'
import { BidSheet, QuoteShortcuts, SimpleBidSheet } from './BidSheet'
import { useQuoteChannels } from './ContractChain'
import { defaultPricing } from '../model/quotePricing'
import { ImportQuote } from './ImportQuote'
import { ExportQuote } from './ExportQuote'
import { externalQuote, type ExternalQuote } from '../model/quoteExport'
import { BidList, type BidListPosition } from './BidList'
import {
  bidKindLabel, draftFromSheet, firstBidIssue, quoteStage, sameDraft, selectBid, simpleDraftFromSheet,
  validateSheet, validateSimpleBid, type BidDraft, type SimpleBidDraft,
} from '../model/bidDraft'
import { useQuoteLabels } from '../model/projectLabels'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { formatMoney } from '@Shared/utils/currency'
import { createConflictReload, isApprovalSettingsChanged, projectsBaseUrl, writeProjects } from '../api/projectApi'
import { getApiErrorMessage, isConflictError, isForbiddenError, isHttpStatus, isNotFoundError, isUnauthorizedError } from '@Shared/api/httpError'
import type { ProjectDetail, ProjectMetadata, ProjectQuote } from '../api/projectApi'
import styles from './BidDesk.module.css'

interface BidDeskProps {
  meta: ProjectMetadata
  project: ProjectDetail
  quoteId: string | null
  listPosition: BidListPosition | null
  rememberList: (position: BidListPosition) => void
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
  meta, project, quoteId, listPosition, rememberList, backLink, refresh, onChange, onSelect, onHandled, onLock,
}: BidDeskProps) {
  const text = useBilingualText()
  const statuses = useQuoteLabels()
  const { quote, active, canEdit, canCreate, canCopy, canWithdraw, canSubmit, decisionStep, missing } = selectBid(project, meta, quoteId)
  const hintId = useId()
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const preview = useBidChain(canEdit, meta)
  const [changes, setChanges] = useState<BidDraft | SimpleBidDraft | null>(null)
  const [attempted, setAttempted] = useState(false)
  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState<ExternalQuote | null>(null)
  const [sheetKey, setSheetKey] = useState(0)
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
  const simple = quote?.kind === 'simple'
  const original = !quote ? null : simple ? simpleDraftFromSheet(quote) : draftFromSheet(quote)
  const current = canEdit ? changes ?? original : original
  const draft = current && 'lines' in current ? current : null
  const simpleDraft = current && 'total' in current ? current : null
  const channels = useQuoteChannels(meta.canReadChannels && project.channels !== null, canEdit && !simple)
  const channelLookupBlocked = !!draft?.partners.length && channels.blocked
  const report = draft ? validateSheet(draft, text, channels.ids) : null
  const simpleReport = simpleDraft ? validateSimpleBid(simpleDraft, text) : null
  const amounts = simpleReport ?? report
  const hasDraftChanges = canEdit && changes !== null
  const dirty = hasDraftChanges || opinion !== ''
  const actionPending = importing || Boolean(exporting || busy)
  const locked = dirty || actionPending || Boolean(conflict || confirm)
  const { confirmLeave, commit } = useWorkspaceGuard(dirty, actionPending)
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

  function updateDraft(next: BidDraft | SimpleBidDraft) {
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
    if (channelLookupBlocked) return false
    if (amounts?.input) return true
    setAttempted(true)
    requestAnimationFrame(() => {
      const field = paper.current?.querySelector<HTMLElement>('[data-bid-invalid]')
      field?.focus({ preventScroll: true })
      field?.scrollIntoView({ block: 'center' })
    })
    return false
  }

  function previewExport() {
    if (!quote || !report || conflict || busy || channelLookupBlocked) return
    if (canEdit && !validateInput()) {
      notifications.show({ color: 'orange', message: text('请补全报价并修正标记的字段后再导出。', 'Complete the quote and correct the marked fields before exporting.') })
      return
    }
    const sale = externalQuote(quote, canEdit ? report : undefined)
    if (!sale) {
      notifications.show({ color: 'orange', message: text('请核对报价明细和含税合计后再导出。', 'Check quoted items and the total before exporting.') })
      return
    }
    setExporting(sale)
  }

  function ask(command: Confirmation) {
    if (command === 'submit' && (!canSubmit || !validateInput())) return
    setConfirm({ command, approvalVersion: preview.version })
  }

  async function run(command: Command, kind: NonNullable<ProjectQuote['kind']> = 'standard') {
    if (inFlight.current || conflict) return
    if ((command === 'create' && (!canCreate || dirty)) || (command === 'copy' && (!canCopy || dirty))) return
    if (command === 'save' && (!canEdit || !validateInput())) return
    if (command === 'submit' && (!canSubmit || channelLookupBlocked || !preview.ready || preview.version !== confirm?.approvalVersion)) return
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
        const next = command === 'create' ? await write(base, { kind }) : await write(`${path}/copy`)
        const created = next.content.quotes.at(-1)
        const expectedKind = command === 'create' ? kind : quote?.kind ?? 'standard'
        if (!created?.id || created.status !== 'draft' || (created.kind ?? 'standard') !== expectedKind || quotes.some((item) => item.id === created.id)) {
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
          onChange(next)
          if (deleting) onSelect(null)
        })
        success(deleting ? text('报价单已删除', 'Quote deleted') : text('报价单已撤回', 'Quote withdrawn'))
        return
      }
      if (command === 'save' || command === 'submit') {
        if (!amounts?.input || simple !== Boolean(simpleReport)) return
        const saved = await write(simple ? `${path}/simple` : path, amounts.input, 'put')
        const savedQuote = saved.content.quotes.find((item) => item.id === quote.id)
        if (savedQuote?.status !== 'draft' || (savedQuote.kind ?? 'standard') !== (quote.kind ?? 'standard')) throw new Error('Invalid draft')
        if (simple && (savedQuote.total !== amounts.total || savedQuote.costTotal !== amounts.costTotal)) {
          setConflict({ version, saved: false, reloadFailed: false })
          return
        }
        version = saved.version
        resetInput()
        onChange(saved)
        if (command === 'save') {
          success(text('报价已保存', 'Quote saved'))
          return
        }
        // Do not silently submit after a settings refresh or a change in the confirmed amount.
        if (approvalVersion.current !== preview.version || savedQuote.total !== amounts.total || savedQuote.costTotal !== amounts.costTotal ||
          !selectBid(saved, meta, quote.id).canSubmit) {
          setFailure(text('报价已保存。请核对报价和审批链后重新提交。', 'Quote saved. Check the quote and reviewers before submitting again.'))
          return
        }
        const submitted = await write(`${path}/submit`, { approvalVersion: preview.version })
        commit(() => onChange(submitted))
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
      if (saved && isApprovalSettingsChanged(error)) {
        preview.chain.retry()
        setFailure(text('报价已保存，审批路线已更新。请核对最新审批预览后重新提交。',
          'Quote saved. The approval route changed. Check the latest preview and submit again.'))
      } else if (isConflictError(error)) {
        setConflict({ version, saved, reloadFailed: false })
      } else {
        if ((command === 'save' || command === 'submit') && draft?.partners.length && (isHttpStatus(error, 400) || isForbiddenError(error))) {
          channels.retry()
        }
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
    if (quote?.historicalReview) return null
    if (quote?.status === 'draft' && project.result === 'open' && !canEdit) return text(
      '仅项目负责人或管理员可提交报价。', 'Only the project owner or an administrator can submit a quote.')
    if (canEdit && project.stage !== quoteStage) return project.stage > quoteStage
      ? text('请先回退到「引导采购」再提交报价。', 'Move back to Procurement before submitting a quote.')
      : text('仅在引导采购阶段可提交审批。', 'Submit quotes only at procurement guidance.')
    if (canEdit && active?.historicalReview) return active.status === 'pending'
      ? text(`${active.code} 待核价，请管理员到「报价审批」核价确认。`, `${active.code} needs price verification by an administrator in Quote approvals.`)
      : text(`${active.code} 已核价通过，不能提交其他报价单。`, `${active.code} is verified. No other quote can be submitted.`)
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

  function approvalHint() {
    if (!canSubmit || preview.ready) return null
    if (preview.chain.status === 'failed') return text('请在「审批预览」重新读取审批链。', 'Reload reviewers in the approval preview.')
    if (preview.chain.status === 'unconfigured') return text('尚未配置审批路线，需由管理员在「审批设置」配置至少一级审批。',
      'An administrator must configure at least one approval level in Approval settings.')
    return preview.issue
  }

  function draftHint() {
    if (!canEdit) return null
    if (conflict) return text('项目已更新，请在页首刷新最新数据并核对。', 'Project changed. Reload and review the latest data at the top of the page.')
    if (simpleReport) return Object.values(simpleReport.errors)[0] ?? null
    if (!draft || !report) return null
    if (channelLookupBlocked) {
      if (!channels.canRead) return text('渠道访问权限已变化，请刷新项目。', 'Reseller access changed. Refresh the project.')
      return channels.failed ? text('请在「合同链」重新加载渠道。', 'Reload resellers in the contract chain.')
        : text('正在核对合同链中的渠道。', 'Checking resellers in the contract chain.')
    }
    return firstBidIssue(draft, report, text)
  }

  const submissionHint = guidance() ?? approvalHint()
  const inputIssue = draftHint()
  const submitLabel = text('提交审批', 'Submit for approval')
  const saveLabel = text('保存报价', 'Save quote')
  const create = canCreate && <Menu position="bottom-end" width="max-content" withinPortal>
    <Menu.Target>
      <Button type="button" h="var(--app-toolbar-field-size)" disabled={Boolean(conflict) || dirty} loading={busy === 'create'}
        leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />} rightSection={<Icon path={mdiChevronDown} size={0.8} aria-hidden />}>
        {text('新建报价', 'Create quote')}
      </Button>
    </Menu.Target>
    <Menu.Dropdown>
      {(['standard', 'simple'] as const).map(kind => <Menu.Item key={kind} aria-label={bidKindLabel(kind, text)} onClick={() => { void run('create', kind) }}>
        <Text size="sm" fw={600}>{bidKindLabel(kind, text)}</Text>
        <Text size="xs" c="dimmed">{kind === 'simple'
          ? text('按商机金额和预估毛利预填整单金额', 'Start with the opportunity amount and estimated profit')
          : text('按产品明细计价，可配置合同链', 'Price individual items and configure the contract chain')}</Text>
      </Menu.Item>)}
    </Menu.Dropdown>
  </Menu>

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
              {quote && !simple && <Button type="button" variant="light" h="var(--app-toolbar-field-size)" aria-haspopup="dialog"
                leftSection={<Icon path={mdiDownloadOutline} size={0.85} aria-hidden />}
                disabled={Boolean(conflict) || channelLookupBlocked || (!canEdit && !quote.lines.length)} onClick={previewExport}>
                {text('导出报价单', 'Export quote')}
              </Button>}
              {canCopy && <Tooltip label={text('请先保存或放弃当前修改后再复制', 'Save or discard unsaved changes before copying')}
                disabled={!dirty || Boolean(conflict)} events={{ hover: true, focus: true, touch: false }}>
                <Button type="button" variant="default" h="var(--app-toolbar-field-size)" loading={busy === 'copy'}
                  leftSection={<Icon path={mdiContentCopy} size={0.8} aria-hidden />} disabled={Boolean(conflict) || dirty}
                  onClick={() => { void run('copy') }}>{text('复制报价', 'Copy quote')}</Button>
              </Tooltip>}
              {canWithdraw && <Button type="button" variant="outline" color="orange" aria-haspopup="dialog" h="var(--app-toolbar-field-size)"
                disabled={Boolean(conflict)} onClick={() => ask('withdraw')}>{text('撤回报价', 'Withdraw quote')}</Button>}
              {canEdit && <Button type="button" variant="subtle" color="red" aria-haspopup="dialog" h="var(--app-toolbar-field-size)"
                disabled={Boolean(conflict)} onClick={() => ask('delete')}>{text('删除报价', 'Delete quote')}</Button>}
            </>}>
              {backLink}
              <Title order={1} fz="1.5rem">{text('报价单', 'Quote')}{quote && ` ${quote.code}`}</Title>
              {quote && <Badge size="lg" variant="light" color="gray">{bidKindLabel(quote.kind, text)}</Badge>}
              {quote && <Badge size="lg" variant="light" color={statuses[quote.status][1]}>
                {quote.historicalReview && quote.status === 'pending' ? text('待核价', 'Awaiting verification') : statuses[quote.status][0]}
              </Badge>}
              {dirty && <Badge size="lg" color="orange">{text('未保存', 'Unsaved')}</Badge>}
              {quote && !simple && <QuoteShortcuts />}
            </WorkspaceToolbar>
            {quote && simpleDraft && simpleReport ? <SimpleBidSheet project={project} quote={quote} draft={simpleDraft} report={simpleReport}
              attempted={attempted} change={canEdit ? updateDraft : undefined} />
              : quote && draft && report ? <BidSheet key={sheetKey} project={project} quote={quote} draft={draft} report={report} channels={channels}
              attempted={attempted} change={canEdit ? updateDraft : undefined}
              onImport={canEdit && !conflict ? () => setImporting(true) : undefined} />
              : <Empty appearance="panel" title={text('未找到指定报价单', 'Quote not found')} />}
          </Stack>
          {!canEdit && submissionHint && <Group gap={8} className={styles.hint} wrap="nowrap">
            <Icon path={mdiInformationOutline} size={0.8} aria-hidden />
            <Text size="sm" c="dimmed">{submissionHint}</Text>
          </Group>}
          {quote && (quote.status !== 'draft' || canEdit) && <BidReview key={project.version} meta={meta} quote={quote} preview={preview}
            decision={decisionStep !== null ? {
              step: decisionStep, opinion, change: updateOpinion, locked: Boolean(conflict),
              decide: (approve) => { void run(approve ? 'approve' : 'reject') },
              pending: busy === 'approve' || busy === 'reject' ? busy : null,
            } : undefined} />}
          {canEdit && <Group className={styles.commands} justify="space-between" wrap="wrap" gap="sm">
            {(submissionHint || inputIssue) && <Stack id={hintId} role="status" gap={2} w="100%">
              {submissionHint && <Text size="sm"><strong>{text('暂不能提交报价：', 'Cannot submit quote: ')}</strong>{submissionHint}</Text>}
              {inputIssue && <Text size="sm"><strong>{text('暂不能保存或提交：', 'Cannot save or submit: ')}</strong>
                {attempted && inputIssue === report?.totalError
                  ? text('请核对「产品明细」下方的合计金额。', 'Check the totals under Product items.') : inputIssue}</Text>}
            </Stack>}
            {draft && report && <Group gap="lg" className={styles.totals}>
              <div><Text size="xs" c="dimmed">{text('采购成本', 'Purchase cost')}</Text>
                <strong>{report.costTotal === null ? '—' : formatMoney(report.costTotal)}</strong></div>
              <div><Text size="xs" c="dimmed">{text('含税报价', 'Quote incl. tax')}</Text>
                <strong className={styles.sale}>{report.total === null ? '—' : formatMoney(report.total)}</strong></div>
              <div data-loss={report.profit && report.profit.amount < 0}><Text size="xs" c="dimmed">{text('毛利金额', 'Gross profit')}</Text>
                <strong>{report.profit ? formatMoney(report.profit.amount) : '—'}</strong></div>
              <div data-loss={report.profit && report.profit.amount < 0}><Text size="xs" c="dimmed">{text('毛利率', 'Gross margin')}</Text>
                <strong>{report.profit?.margin ?? '—'}</strong></div>
            </Group>}
            <Group gap="xs" ms="auto">
              {hasDraftChanges && <Button type="button" variant="default" disabled={Boolean(conflict)}
                onClick={() => confirmLeave(() => { resetInput(); setSheetKey(value => value + 1) })}>{text('撤销更改', 'Discard changes')}</Button>}
              <Button type="button"
                leftSection={<Icon path={mdiContentSaveOutline} size={0.85} aria-hidden />}
                disabled={Boolean(conflict) || channelLookupBlocked} loading={busy === 'save'}
                onClick={() => { void run('save') }}>{saveLabel}</Button>
              {canSubmit && <Button type="button" variant="default" aria-haspopup="dialog" onClick={() => ask('submit')}
                aria-describedby={submissionHint || inputIssue ? hintId : undefined}
                loading={busy === 'submit'} disabled={!preview.ready || Boolean(conflict) || channelLookupBlocked}>{submitLabel}</Button>}
            </Group>
          </Group>}
        </>}
      </Stack>
      {exporting && <ExportQuote quote={exporting} unsaved={hasDraftChanges} onClose={() => setExporting(null)} />}
      {importing && canEdit && quote && draft && <ImportQuote replacing={dirty || quote.lines.length > 0} onClose={() => setImporting(false)}
        onImport={({ lines, contractRows }) => {
          updateDraft({ ...draft, lines, contractRows, pricing: defaultPricing(), companyIssue: undefined })
          setSheetKey(value => value + 1)
          setAttempted(false)
          setFailure(null)
          setImporting(false)
        }} />}
      {confirm && quote && <BidConfirmation command={confirm.command} quote={quote} draftTotal={amounts?.total}
        route={preview.version === confirm.approvalVersion && preview.ready ? preview.chain.route?.name : undefined}
        submitIssue={submissionHint || inputIssue}
        dirty={dirty} busy={Boolean(busy)} cancel={() => setConfirm(null)} proceed={() => { void run(confirm.command) }} />}
    </div>
  )
}

function BidConfirmation({ command, quote, draftTotal, route, submitIssue, dirty, busy, cancel, proceed }: {
  command: Confirmation; quote: ProjectQuote; draftTotal?: number | null; route?: string; submitIssue: string | null
  dirty: boolean; busy: boolean; cancel: () => void; proceed: () => void
}) {
  const text = useBilingualText()
  const submit = command === 'submit'
  const deleting = command === 'delete'
  const stale = submit && (!route || !!submitIssue)
  const title = submit ? text('提交报价审批？', 'Submit for approval?')
    : deleting ? text('删除报价单？', 'Delete quote?') : text('撤回报价单？', 'Withdraw quote?')
  const label = submit ? text('确认提交', 'Confirm submission')
    : deleting ? text('确认删除', 'Delete') : text('确认撤回', 'Withdraw')
  const description = submit
    ? text(`将按「${route}」审批。提交后不能编辑或删除。该单审批中或已通过时，不能提交其他报价单。`,
      `Review route: ${route}. This quote will be locked. Pending or approved quotes block other submissions.`)
    : deleting ? text('删除后无法恢复。', 'This cannot be undone.')
    : quote.status === 'approved' ? text('撤回后项目不再引用该单，须有其他报价单通过审批才能从「引导采购」进入下一阶段。',
      'After withdrawal, another quote must be approved before the project can advance from procurement guidance.')
    : text('撤回将终止审批，保留已有审批记录。该单不能再次提交。',
      'Withdrawal ends the review and keeps its history. This quote cannot be resubmitted.')

  return <DraggableModal opened appearance="compact" size="md" busy={busy} withCloseButton={!busy}
    onClose={() => { if (!busy) cancel() }} title={title}>
    <Stack gap="md">
      <Text fw={600}>{quote.code} · {formatMoney(submit ? draftTotal ?? quote.total : quote.total)}</Text>
      {stale ? <Alert color="orange" role="alert">{submitIssue ||
        text('审批路线已失效，请取消并核对最新预览。', 'Cancel and check the latest approval preview.')}</Alert>
        : <Text size="sm" className={styles.prose}>{description}</Text>}
      {submit && dirty && !stale && <Text size="sm">{text('确认提交时会先保存本次修改。', 'Submitting will save your changes first.')}</Text>}
      {!submit && dirty && <Text size="sm" c="red">{text('未保存的修改将丢失。', 'Unsaved changes will be lost.')}</Text>}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={cancel} cancelDisabled={busy}
        submitLabel={label} submitColor={submit ? undefined : deleting ? 'red' : 'orange'} submitDisabled={stale}
        saving={busy} onSubmitClick={proceed} />
    </Stack>
  </DraggableModal>
}
