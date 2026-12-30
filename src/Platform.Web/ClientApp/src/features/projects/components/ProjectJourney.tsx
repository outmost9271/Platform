import { Alert, Badge, Button, Checkbox, Group, Indicator, Progress, Stack, Text, Textarea, Title, Tooltip, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import {
  mdiArrowRight, mdiCheckBold, mdiCheckCircleOutline, mdiChevronRight, mdiClipboardListOutline, mdiContentSaveOutline, mdiEyeOutline,
  mdiFlagOutline, mdiInformationOutline, mdiLockOutline, mdiPencilOutline, mdiUndoVariant,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useId, useLayoutEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AppSelect } from '@Shared/ui/AppSelect'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { useQuoteLabels, useStageFieldLabel, useStageText } from '../model/projectLabels'
import { formatMoney } from '@Shared/utils/currency'
import { activeBid, quoteStage } from '../model/bidDraft'
import { computeGrossProfit } from '../model/quoteMath'
import { useProjectMutation } from '../hooks/useProjectMutation'
import { applicableTasks, closingStage, projectQuotes, projectSteps, stageCommand, stageDraft, stageGaps, stageRollback, validSignedAmount, type StageDraft } from '../model/workflow'
import { ClosingFields } from './ClosingFields'
import { HorizontalStages } from './HorizontalStages'
import { writeProjects, type ProjectDetail, type ProjectMetadata, type StageDefinition } from '../api/projectApi'
import css from './Journey.module.css'

export type DetailActions = {
  project: ProjectDetail
  meta: ProjectMetadata
  onChange: (next: ProjectDetail) => void
  onLock: (locked: boolean) => void
}

function AmountRow({ label, value }: { label: string; value: string }) {
  return <Group gap={6} align="baseline">
    <Text size="sm" c="dimmed">{label}</Text>
    <Text ms="auto" ta="end" fw={600}>{value}</Text>
  </Group>
}

function StageFields({ step, draft, edit }: {
  step: StageDefinition; draft: StageDraft; edit?: (patch: Partial<StageDraft>) => void
}) {
  const text = useBilingualText()
  const fieldLabel = useStageFieldLabel()
  const { t } = useTranslation()
  const minRows = step.number === quoteStage ? 1 : step.fields.length > 3 ? 2 : 3
  const fields = step.fields.map((name) => ({
    label: fieldLabel(name), value: draft.fields[name], minRows, maxLength: 4000,
    placeholder: t(`projects.hints.${name}`, { defaultValue: '' }),
    update: (value: string) => edit?.({ fields: { ...draft.fields, [name]: value } }),
  }))
  if (step.number === 1) {
    fields.unshift({
      label: fieldLabel('客户需求'), value: draft.requirement, minRows: 4, maxLength: 4000,
      placeholder: text('客户遇到了什么问题？希望达到什么目标？', 'Describe the problem and expected outcome'),
      update: (requirement) => edit?.({ requirement }),
    }, {
      label: fieldLabel('预算或资金情况'), value: draft.budget, minRows: 2, maxLength: 2000,
      placeholder: text('记录预算范围、资金来源或待确认事项', 'Budget range, funding source or open questions'),
      update: (budget) => edit?.({ budget }),
    })
  }
  if (!edit) {
    return <Stack gap={0}>
      {fields.map(({ label, value }) => <section key={label} className={css.readField}>
        <Title order={3}>{label}</Title>
        <Text className={css.prose}>{value || '—'}</Text>
      </section>)}
    </Stack>
  }
  return <Stack className={css.editFields} gap="md">
    {fields.map(({ update, ...field }) => <Textarea key={field.label} {...field} required autosize maxRows={10}
      onChange={(event) => update(event.currentTarget.value)} />)}
  </Stack>
}

function RollbackDialog({ project, meta, onChange, current, selected, options, dismiss }: Omit<DetailActions, 'onLock'> & {
  current: StageDefinition; selected?: StageDefinition; options: NonNullable<ReturnType<typeof stageRollback>>; dismiss: () => void
}) {
  const text = useBilingualText()
  const stageText = useStageText()
  const [target, setTarget] = useState(selected ?? options.targets.at(-1)!)
  const { run, busy, conflict, feedback } = useProjectMutation(project, onChange)
  useWorkspaceGuard(false, busy)
  const from = stageText(current.name)
  const to = stageText(target.name)
  function confirm() {
    if (busy || conflict || options.pending || !options.targets.some((item) => item.number === target.number)) return
    void run(async () => {
      const next = await writeProjects<ProjectDetail>(`/${project.id}/rollback`, {
        version: project.version, targetStage: target.number,
      }, meta.requestToken)
      onChange(next)
      notifications.show({ color: 'teal', message: text(`项目已退回「${to}」`, `Project moved back to ${to}`) })
    })
  }
  return <DraggableModal opened appearance="compact" title={text('回退项目阶段', 'Move project back')} size="md"
    onClose={() => { if (!busy) dismiss() }} busy={busy} withCloseButton={!busy}>
    <Stack gap="md">
      {selected ? <Text>{text(`确认将项目从「${from}」退回到「${to}」吗？`, `Move the project from ${from} back to ${to}?`)}</Text> : <>
        <Text size="sm">{text(`当前阶段：${from}`, `Current stage: ${from}`)}</Text>
        <AppSelect label={text('退回到', 'Move back to')} allowDeselect={false} value={String(target.number)} disabled={conflict}
          data={options.targets.map((stage) => ({ value: String(stage.number), label: stageText(stage.name) }))}
          onChange={(value) => {
            const stage = options.targets.find((item) => String(item.number) === value)
            if (stage) setTarget(stage)
          }} />
      </>}
      <Text size="sm" c="dimmed">{text('已保存的内容和勾选会保留。回退后，项目需从该阶段重新逐步推进。',
        'Saved details and checks are kept. Advance through the stages again from the selected stage.')}</Text>
      {options.approved && <Alert color="orange">{text('回退不会撤回已通过的报价单。如需更换，请由原提交人在引导采购阶段撤回，再提交其他报价单。',
        'Moving back keeps the approved quote. To replace it, the original submitter must withdraw it at procurement guidance before another quote can be submitted.')}</Alert>}
      {feedback}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={dismiss} submitLabel={text('确认回退', 'Confirm move')}
        submitColor="orange" onSubmitClick={confirm} saving={busy} cancelDisabled={busy} submitDisabled={conflict} />
    </Stack>
  </DraggableModal>
}

export default function ProjectJourney({ project, meta, onChange, onLock, onQuote, onCloseProject }: DetailActions & {
  onQuote: (id: string | null) => void; onCloseProject: () => void
}) {
  const { t } = useTranslation()
  const text = useBilingualText()
  const stageText = useStageText()
  const horizontal = meta.stageLayout === 'horizontal'
  const closed = project.result !== 'open'
  const stages = projectSteps(project, meta)
  const position = closed ? stages.length - 1 : project.stagePath.indexOf(project.stage)
  const current = stages[position]
  const finalStage = current.number === closingStage
  const blockedTitle = finalStage ? text('暂不能完结', 'Cannot close yet') : text('暂不能推进', 'Cannot advance yet')
  const enteringClosing = stages[position + 1]?.number === closingStage
  const [view, setView] = useState(current.number)
  const [initial] = useState(() => stageDraft(project, current))
  const [draft, setDraft] = useState(initial)
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft)
  const { busy, conflict, feedback, run } = useProjectMutation(project, onChange)
  useWorkspaceGuard(dirty || conflict, busy)
  const [rollbackOpen, setRollbackOpen] = useState(false)
  const locked = dirty || busy || conflict || rollbackOpen
  useLayoutEffect(() => { onLock(locked); return () => onLock(false) }, [locked, onLock])
  const viewingCurrent = view === current.number
  const step = stages.find((item) => item.number === view) ?? current
  const { quotes } = project.content
  const { latestSaved, approved } = projectQuotes(quotes)
  const beforeDiscovery = !latestSaved && project.stage === 1 && project.stagePath[1] === quoteStage
  const canManage = !closed && viewingCurrent && (meta.isAdmin || meta.userId === project.ownerId)
  const editing = canManage && !beforeDiscovery
  const shown = viewingCurrent ? draft : stageDraft(project, step)
  const gaps = stageGaps(step, shown)
  const fieldLabel = useStageFieldLabel(shown.fields.项目结果 === 'won')
  const hintId = useId()
  const patch = (values: Partial<StageDraft>) => setDraft((prev) => ({ ...prev, ...values }))
  const procurement = view === quoteStage
  const quote = procurement ? activeBid(quotes) ?? quotes.findLast(item => item.status === 'draft') ?? quotes.at(-1) : undefined
  const profit = (procurement || view === 5) && approved && Number.isFinite(approved.costTotal)
    ? computeGrossProfit(approved.total, approved.costTotal) : null
  const quoteLabels = useQuoteLabels()
  const [quoteLabel, quoteColor] = quote ? quoteLabels[quote.status] : [text('未编制', 'Not created'), 'gray']
  const needsApproval = project.stage === quoteStage && !approved
  const tasks = applicableTasks(step, shown)
  function changeTask(task: string, checked: boolean) {
    if (!editing || busy || !tasks.includes(task)) return
    patch({ completedTasks: tasks.filter(name => name === task ? checked : draft.completedTasks.includes(name)) })
  }
  const confirmed = tasks.length - gaps.tasks
  const signed = draft.fields.实际签约金额
  const invalidAmount = finalStage && !!signed && !validSignedAmount(signed)
  const ready = canManage && !!latestSaved && (finalStage ? project.canComplete : project.stageReady) && !needsApproval &&
    !project.progressBlockReason && !invalidAmount && !locked
  const rollback = stageRollback(project, meta)
  const blocked = conflict ? text('请先刷新最新数据', 'Load the latest version first')
    : dirty ? text('请先保存当前阶段的修改', 'Save your current stage changes first')
      : rollback?.pending ? text('报价审批中，审批结束后才能回退', 'Wait for the quote review to finish') : null

  function approvalHint() {
    if (!needsApproval) {
      return finalStage && !approved && !project.progressBlockReason
        ? text('请回退到「引导采购」，提交报价并完成审批。', 'Move back to Procurement and obtain quote approval.') : null
    }
    if (quote?.status === 'pending') {
      if (project.progressBlockReason || dirty || gaps.fields || gaps.tasks) return text(
        `${quote.code} 审批中，还需等待全部通过。`, `${quote.code} is in review. Wait for all approvals.`)
      const next = enteringClosing ? text('报价审批通过后可进入项目完结', 'Approval is required before closing')
        : text('报价审批通过后可进入制定投标策略阶段', 'Approval is required before bid strategy')
      return text(`${quote.code} 审批中，${next}。`, `${quote.code} is in review. ${next}.`)
    }
    if (quote?.status === 'approved') return text('请在「报价单」核对是否只有一张报价全部审批通过且未撤回。',
      'Check that exactly one quote has all approvals and has not been withdrawn.')
    if (quote?.status === 'rejected' || quote?.status === 'withdrawn') return text(
      `${quote.code} ${quoteLabel}，请新建或复制报价单并重新提交审批。`,
      `${quote.code}: ${quoteLabel}. Create or copy a quote and submit it for approval.`)
    return text('尚无生效报价，需在「报价单」提交审批并等待全部通过。', 'Submit a quote under Quotes and wait for all approvals.')
  }

  function progressHint() {
    if (ready) return <Text size="sm">{finalStage ? text('已满足完结条件', 'Ready to close') : text('已满足推进条件', 'Ready to proceed')}</Text>
    const separator = text('、', ', ')
    const fields = gaps.missingFields.map(name => {
      const label = fieldLabel(name)
      return step.number === 1 ? label.split(/[（(]/)[0].trim() : label
    })
    const notices = [
      project.progressBlockReason,
      !canManage && text('仅项目负责人或管理员可推进或完结项目。', 'Only the owner or an administrator can advance or close this project.'),
      conflict && text('请先刷新最新数据', 'Load the latest version first'),
      invalidAmount && text('实际签约金额须为不超过一万亿元的正数，最多两位小数。', 'Enter a positive signed amount up to CNY 1 trillion with at most two decimals.'),
      !latestSaved && !project.progressBlockReason && t('projects.quote.saveItems'),
      approvalHint(),
      dirty && !conflict && (gaps.fields || gaps.tasks || invalidAmount
        ? text('当前阶段的修改尚未保存。', 'Current stage changes are unsaved.') : text('请先保存阶段信息', 'Save progress first')),
    ].filter((notice): notice is string => !!notice)
    if (!notices.length && !gaps.fields && !gaps.tasks) {
      if (locked) return null
      notices.push(text('请刷新项目，核对已保存的阶段信息和报价审批记录。', 'Refresh the project and check the saved stage and quote approvals.'))
    }
    return <Stack gap={2}>
      <Text size="sm"><strong>{blockedTitle}</strong>
        {notices.length > 0 && <>{text('：', ': ')}<span>{notices[0]}</span></>}</Text>
      {gaps.fields > 0 && <Text size="sm"><span>{text(`还需填写 ${gaps.fields} 项信息`, `Fields to complete (${gaps.fields})`)}</span>
        {text('：', ': ')}{fields.join(separator)}</Text>}
      {gaps.tasks > 0 && <Text size="sm"><span>{text(`还需确认 ${gaps.tasks} 个事项`, `Items to confirm (${gaps.tasks})`)}</span>
        {text('：', ': ')}{gaps.missingTasks.map(stageText).join(separator)}</Text>}
      {notices.slice(1).map(notice => <Text size="sm" key={notice}>{notice}</Text>)}
    </Stack>
  }

  function update(advance: boolean) {
    if (!editing || conflict || invalidAmount || (advance && (!ready || finalStage))) return
    void run(async () => {
      const next = await writeProjects<ProjectDetail>(`/${project.id}/${advance ? 'advance' : 'stage'}`,
        advance ? { version: project.version } : stageCommand(project, draft), meta.requestToken, advance ? 'post' : 'put')
      onChange(next)
      notifications.show({ color: 'teal', message: advance ? text(`已进入${stages[position + 1].name}`, 'Stage advanced') : text('阶段信息已保存', 'Progress saved') })
    })
  }

  const hint = !closed && viewingCurrent ? progressHint() : null
  return <div className={horizontal ? css.horizontalJourney : css.journey}>
    {horizontal ? <HorizontalStages stages={stages} position={position} view={view} closed={closed} saved={project.content.stages}
      draft={draft} editing={editing} busy={busy} onView={setView} onCheck={changeTask} /> :
    <nav className={css.timeline} aria-label={text('项目阶段', 'Project stages')}>
      {stages.map(({ number, name: label }, index) => {
        const future = index > position
        const done = closed || index < position
        return <UnstyledButton key={number} className={css.step} data-active={number === view} data-done={done}
          aria-pressed={number === view} aria-current={number === current.number ? 'step' : undefined}
          disabled={future || busy} onClick={() => setView(number)}>
          <Indicator disabled={!done} position="bottom-end" offset={3} size={16} color="teal.9" zIndex={1}
            classNames={{ indicator: css.check }} label={<Icon path={mdiCheckBold} size={0.48} aria-hidden />}>
            <span className={css.node}>{number === closingStage ? <Icon path={mdiFlagOutline} size={0.72} aria-hidden /> : index + 1}</span>
          </Indicator>
          <span>{stageText(label)}{done && <VisuallyHidden>{text('已完成', 'Completed')}</VisuallyHidden>}</span>
          {number === project.stage && !closed && <Badge variant="light" size="sm">{text('当前', 'Now')}</Badge>}
        </UnstyledButton>
      })}
    </nav>}
    <Stack gap="lg" className={css.work}>
      <Group gap="sm" justify="space-between">
        <Group gap="sm">
          <Title order={2} fz="var(--app-section-title-size)">{closed && viewingCurrent ? text('项目已完结', 'Project closed') : stageText(step.name)}</Title>
          {!editing && <Badge color="gray" leftSection={<Icon path={mdiLockOutline} size={0.58} />}>{text('只读', 'Read only')}</Badge>}
          {editing && <Badge variant="light" color={dirty ? 'orange' : undefined} leftSection={<Icon path={mdiPencilOutline} size={0.58} aria-hidden />}>
            {dirty ? text('未保存', 'Unsaved') : text('可编辑', 'Editable')}
          </Badge>}
        </Group>
        {(rollback || !viewingCurrent) && <Group className={css.stageActions} gap="xs" justify="flex-end">
          {rollback && <Tooltip label={blocked} disabled={!blocked} events={{ hover: true, focus: true, touch: false }}>
            <Button variant="default" px="sm" leftSection={<Icon path={mdiUndoVariant} size={0.8} aria-hidden />}
              aria-haspopup="dialog" disabled={busy} data-disabled={blocked ? true : undefined} aria-disabled={!!blocked || busy}
              onClick={() => { if (!locked && !blocked) setRollbackOpen(true) }}>
              {viewingCurrent ? text('回退项目阶段', 'Move project back') : text('将项目退回此阶段', 'Move project back here')}
            </Button>
          </Tooltip>}
          {!viewingCurrent && <Button variant="light" px="sm" leftSection={<Icon path={mdiEyeOutline} size={0.8} aria-hidden />}
            disabled={busy} onClick={() => setView(current.number)}>
            {closed ? text('查看完结结果', 'View outcome') : text('查看当前阶段', 'View current stage')}</Button>}
        </Group>}
      </Group>
      {!closed && !viewingCurrent && project.progressBlockReason && <Alert color="orange" role="status" title={blockedTitle}>
        {project.progressBlockReason}
      </Alert>}
      {rollback && blocked && !viewingCurrent && <Text size="sm" c="dimmed">{text(`暂不能回退：${blocked}`, `Cannot move back: ${blocked}`)}</Text>}
      {rollbackOpen && rollback && <RollbackDialog project={project} meta={meta} onChange={onChange} current={current}
        selected={viewingCurrent ? undefined : step} options={rollback} dismiss={() => setRollbackOpen(false)} />}
      <div className={css.main} inert={busy || undefined} aria-busy={busy}>
        {view === closingStage ? <ClosingFields draft={shown} edit={editing ? patch : undefined} createdAt={project.createdAt}
          approvedAmount={approved?.total} /> : <StageFields step={step} draft={shown} edit={editing ? patch : undefined} />}
        <aside className={css.conditions}>
          {!horizontal && tasks.length > 0 && <Stack gap="xs">
            <Group justify="space-between" wrap="nowrap">
              <Group gap={8} wrap="nowrap">
                <Icon path={mdiClipboardListOutline} size={0.88} color="var(--mantine-color-anchor)" aria-hidden />
                <Text fw={600}>{text('确认事项', 'Checklist')}</Text>
              </Group>
              <Text className={css.count} size="sm" c="dimmed"><strong>{confirmed}</strong> / {tasks.length}</Text>
            </Group>
            <Progress size={5} color="var(--app-measure)" bg="var(--app-list-pressed)" value={confirmed / tasks.length * 100}
              aria-label={text('事项完成进度', 'Checklist progress')} />
            <Stack gap={0}>
              {tasks.map((task) => <Checkbox key={task} label={stageText(task)} checked={shown.completedTasks.includes(task)} disabled={!editing}
                classNames={{ root: css.task, inner: css.taskBox, labelWrapper: css.taskCopy, label: css.taskLabel }}
                iconColor="var(--app-filled-foreground)" onChange={event => changeTask(task, event.currentTarget.checked)} />)}
            </Stack>
          </Stack>}
          {view === closingStage && <Stack gap="xs" className={tasks.length ? css.document : undefined}>
            {approved && <AmountRow label={text('生效报价', 'Approved quote')} value={formatMoney(approved.total)} />}
            {!closed && <Text size="sm" c="dimmed">{shown.fields.项目结果 === 'won'
              ? text('请按合同核对签约金额。业绩仍按生效报价统计。', 'Verify the signed amount. Performance uses the approved quote.')
              : text('保存阶段不会完结项目。确认完结后，项目才转为只读。', 'Saving keeps the project open. Confirm closure to make it read-only.')}</Text>}
          </Stack>}
          {view <= quoteStage && <Stack className={css.document} gap={6} role="group" aria-label={text('报价单', 'Quotation')}>
            <Group gap="xs">
              <Text fw={600}>{text('报价单', 'Quotation')}</Text>
              {procurement ? <Badge variant="light" color={quoteColor}>{quoteLabel}</Badge> :
                <Badge variant="light" color={latestSaved ? 'teal' : 'orange'}>{latestSaved ? t('projects.quote.saved') : t('projects.quote.empty')}</Badge>}
              <Button ms="auto" variant="subtle" size="compact-sm" onClick={() => onQuote(quote?.id ?? null)} rightSection={<Icon path={mdiChevronRight} size={0.72} aria-hidden />}>
                {canManage && !latestSaved ? text('编制报价', 'Prepare quote') : text('查看报价', 'View quote')}
              </Button>
            </Group>
            {!latestSaved && <Text size="sm">{beforeDiscovery ? t('projects.quote.beforeDiscovery') : t('projects.quote.beforeAdvance')}</Text>}
            {procurement && approved && <AmountRow label={approved.code} value={formatMoney(approved.total)} />}
          </Stack>}
          {approved && profit && <Stack className={css.document} gap={6} role="group" aria-label={text('项目毛利', 'Project gross profit')}>
            {!procurement && <AmountRow label={text('生效报价', 'Approved quote')} value={formatMoney(approved.total)} />}
            <AmountRow label={text('含税成本', 'Cost incl. tax')} value={formatMoney(approved.costTotal)} />
            <AmountRow label={text('毛利金额', 'Gross profit')} value={formatMoney(profit.amount)} />
            <AmountRow label={text('毛利率', 'Gross margin')} value={profit.margin} />
          </Stack>}
        </aside>
      </div>
      {feedback}
      {(hint || canManage) && <Group justify="space-between" className={css.commands}>
        {hint && <Group gap={8} id={hintId} role="status" wrap="nowrap" align="flex-start" className={css.hint} data-ready={ready}>
          <Icon path={ready ? mdiCheckCircleOutline : mdiInformationOutline} size={0.8} aria-hidden />
          {hint}
        </Group>}
        {canManage && <Group gap="xs" className={css.stageButtons}>
          {editing && <Button variant={ready ? 'default' : 'filled'} leftSection={<Icon path={mdiContentSaveOutline} size={0.8} aria-hidden />}
            onClick={() => update(false)} loading={busy && dirty} disabled={conflict || !dirty || invalidAmount}>
            {text('保存阶段', 'Save progress')}</Button>}
          <Button rightSection={<Icon path={finalStage ? mdiFlagOutline : mdiArrowRight} size={0.8} aria-hidden />} disabled={!ready} aria-describedby={hint ? hintId : undefined}
            loading={busy && !dirty} onClick={() => finalStage ? onCloseProject() : update(true)}>
            {finalStage ? text('确认完结', 'Confirm closure') : enteringClosing ? text('进入项目完结', 'Start closing') : text('进入下一阶段', 'Next stage')}</Button>
        </Group>}
      </Group>}
    </Stack>
  </div>
}
