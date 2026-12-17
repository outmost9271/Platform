import { Alert, Badge, Button, Checkbox, Group, Indicator, Progress, Stack, Text, Textarea, Title, Tooltip, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { useWindowEvent } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import {
  mdiArrowRight, mdiCheckBold, mdiCheckCircleOutline, mdiClipboardListOutline, mdiContentSaveOutline, mdiEyeOutline,
  mdiFlagOutline, mdiInformationOutline, mdiLockOutline, mdiPencilOutline, mdiUndoVariant,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AppSelect } from '@Shared/ui/AppSelect'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { useStageText } from '../model/projectLabels'
import { useProjectMutation } from '../hooks/useProjectMutation'
import { stageCommand, stageDraft, stageGaps, stageRollback, type StageDraft } from '../model/workflow'
import { writeProjects, type ProjectDetail, type ProjectMetadata, type StageDefinition } from '../api/projectApi'
import css from './Journey.module.css'

export type DetailActions = {
  project: ProjectDetail
  meta: ProjectMetadata
  onChange: (next: ProjectDetail) => void
  onLock: (locked: boolean) => void
}

function StageFields({ step, draft, edit }: {
  step: StageDefinition; draft: StageDraft; edit?: (patch: Partial<StageDraft>) => void
}) {
  const text = useBilingualText()
  const stageText = useStageText()
  const { t } = useTranslation()
  const first = step.number === 1
  const dateField = useRef<HTMLButtonElement>(null)
  useWindowEvent('resize', () => {
    // Mantine hides the calendar when its trigger leaves the viewport.
    const field = dateField.current
    if (field?.ariaExpanded === 'true') field.scrollIntoView({ block: 'nearest' })
  })
  const labels = first ? [text('客户需求', 'Customer needs'), text('预算或资金情况', 'Budget or funding')] : step.fields
  const valueFor = (label: string, index: number) => first ? (index === 0 ? draft.requirement : draft.budget) : draft.fields[label]
  if (!edit) {
    const fields = labels.map((label, index) => ({ label: stageText(label), value: valueFor(label, index) }))
    if (first) fields.push({ label: text('预计推进时间', 'Target date'), value: draft.expectedDate ?? '' })
    return <Stack gap={0}>
      {fields.map(({ label, value }) => <section key={label} className={css.readField}>
        <Title order={3}>{label}</Title>
        <Text className={css.prose}>{value || '—'}</Text>
      </section>)}
    </Stack>
  }
  return <Stack className={css.editFields} gap="md">
    {labels.map((label, index) => {
      const value = valueFor(label, index)
      const rows = first ? (index === 0 ? 4 : 2) : labels.length > 3 ? 2 : 3
      return <Textarea key={label} label={stageText(label)} value={value} required autosize minRows={rows} maxRows={10}
        placeholder={first ? index === 0 ? text('客户遇到了什么问题？希望达到什么目标？', 'Describe the problem and expected outcome')
          : text('记录预算范围、资金来源或待确认事项', 'Budget range, funding source or open questions')
          : t(`projects.hints.${label}`, { defaultValue: '' })}
        maxLength={first && index === 1 ? 2000 : 4000} onChange={(event) => {
          const next = event.currentTarget.value
          edit(first ? index === 0 ? { requirement: next } : { budget: next } : { fields: { ...draft.fields, [label]: next } })
        }} />
    })}
    {first && <WorkDatePickerInput ref={dateField} label={text('预计推进时间', 'Target date')} required clearable
      value={draft.expectedDate} onChange={(expectedDate) => edit({ expectedDate })} />}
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
      {options.needsApproval && <Alert color="orange">{text('已通过的报价将保留为历史版本，并生成新草稿。再次进入投标阶段后，需重新提交审批。',
        'The approved quote will be archived and copied to a new draft. Resubmit it for approval at the bidding stage.')}</Alert>}
      {feedback}
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={dismiss} submitLabel={text('确认回退', 'Confirm move')}
        submitColor="orange" onSubmitClick={confirm} saving={busy} cancelDisabled={busy} submitDisabled={conflict} />
    </Stack>
  </DraggableModal>
}

export default function ProjectJourney({ project, meta, onChange, onLock, onQuote, onCloseProject }: DetailActions & {
  onQuote: () => void; onCloseProject: () => void
}) {
  const text = useBilingualText()
  const stageText = useStageText()
  const closed = project.stage === 6
  const current = meta.stages.find((stage) => stage.number === Math.min(project.stage, 5))!
  const [view, setView] = useState(project.stage)
  const [initial] = useState(() => stageDraft(project, current))
  const [draft, setDraft] = useState(initial)
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft)
  const { busy, conflict, feedback, run } = useProjectMutation(project, onChange)
  useWorkspaceGuard(dirty || conflict, busy)
  const [rollbackOpen, setRollbackOpen] = useState(false)
  const locked = dirty || busy || conflict || rollbackOpen
  useLayoutEffect(() => { onLock(locked); return () => onLock(false) }, [locked, onLock])
  const viewingCurrent = view === project.stage
  const step = meta.stages.find((item) => item.number === view) ?? current
  const editing = !closed && viewingCurrent && (meta.isAdmin || meta.userId === project.ownerId)
  const shown = viewingCurrent ? draft : stageDraft(project, step)
  const gaps = stageGaps(step, shown)
  const patch = (values: Partial<StageDraft>) => setDraft((prev) => ({ ...prev, ...values }))
  const fifth = project.stage === 5
  const quote = project.content.quotes.at(-1)
  const ready = (fifth ? project.canComplete : project.stageReady) && !locked
  const confirmed = step.tasks.length - gaps.tasks
  const rollback = stageRollback(project, meta)
  const blocked = conflict ? text('请先刷新最新数据', 'Load the latest version first')
    : dirty ? text('请先保存当前阶段的修改', 'Save your current stage changes first')
      : rollback?.pending ? text('报价审批中，审批结束后才能回退', 'Wait for the quote review to finish') : null

  function progressHint() {
    if (conflict) return text('请先刷新最新数据', 'Load the latest version first')
    if (gaps.fields && gaps.tasks) return text(`还需填写 ${gaps.fields} 项信息、确认 ${gaps.tasks} 个事项`,
      `${gaps.fields} fields and ${gaps.tasks} checks remaining`)
    if (gaps.fields) return text(`还需填写 ${gaps.fields} 项信息`, `Fields remaining: ${gaps.fields}`)
    if (gaps.tasks) return text(`还需确认 ${gaps.tasks} 个事项`, `Checks remaining: ${gaps.tasks}`)
    if (dirty) return text('请先保存阶段信息', 'Save progress first')
    if (ready) return fifth ? text('已满足完结条件', 'Ready to close') : text('已满足推进条件', 'Ready to proceed')
    if (fifth && quote?.status !== 'approved') return text('报价审批通过后可登记完结', 'An approved quote is required to close')
    return null
  }

  function update(advance: boolean) {
    if (!editing || conflict || (advance && !ready)) return
    void run(async () => {
      const next = await writeProjects<ProjectDetail>(`/${project.id}/${advance ? 'advance' : 'stage'}`,
        advance ? { version: project.version } : stageCommand(project, draft), meta.requestToken, advance ? 'post' : 'put')
      onChange(next)
      notifications.show({ color: 'teal', message: advance ? text(`已进入${meta.stages[next.stage - 1].name}`, 'Stage advanced') : text('阶段信息已保存', 'Progress saved') })
    })
  }

  const hint = editing ? progressHint() : null
  return <div className={css.journey}>
    <nav className={css.timeline} aria-label={text('项目阶段', 'Project stages')}>
      {[...meta.stages, { number: 6, name: text('项目完结', 'Close project') }].map(({ number, name: label }) => {
        const future = number > project.stage
        const done = closed || number < project.stage
        return <UnstyledButton key={number} className={css.step} data-active={number === view} data-done={done}
          aria-pressed={number === view} aria-current={number === project.stage ? 'step' : undefined}
          disabled={future || busy} onClick={() => setView(number)}>
          <Indicator disabled={!done} position="bottom-end" offset={3} size={16} color="teal.9" zIndex={1}
            classNames={{ indicator: css.check }} label={<Icon path={mdiCheckBold} size={0.48} aria-hidden />}>
            <span className={css.node}>{number === 6 ? <Icon path={mdiFlagOutline} size={0.72} aria-hidden /> : number}</span>
          </Indicator>
          <span>{stageText(label)}{done && <VisuallyHidden>{text('已完成', 'Completed')}</VisuallyHidden>}</span>
          {number === project.stage && !closed && <Badge variant="light" size="sm">{text('当前', 'Now')}</Badge>}
        </UnstyledButton>
      })}
    </nav>
    {view === 6 ? <Stack gap="lg" className={css.outcome}>
      <Group><Title order={2} fz="var(--app-section-title-size)">{text('项目已完结', 'Project closed')}</Title>
        <Badge color={project.result === 'won' ? 'teal' : 'gray'}>{project.result === 'won' ? text('赢单', 'Won') : project.result === 'lost' ? text('输单', 'Lost') : text('无效', 'Invalid')}</Badge>
      </Group>
      <Text size="sm" c="dimmed">{project.completedDate}</Text>
      <Text className={css.prose}>{project.content.completionNote}</Text>
      <Button variant="default" w="fit-content" onClick={onQuote}>{text('查看最终报价', 'View final quote')}</Button>
    </Stack> : <Stack gap="lg" className={css.work}>
      <Group gap="sm" justify="space-between">
        <Group gap="sm">
          <Title order={2} fz="var(--app-section-title-size)">{stageText(step.name)}</Title>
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
            disabled={busy} onClick={() => setView(project.stage)}>
            {closed ? text('查看完结结果', 'View outcome') : text('查看当前阶段', 'View current stage')}</Button>}
        </Group>}
      </Group>
      {rollbackOpen && rollback && <RollbackDialog project={project} meta={meta} onChange={onChange} current={current}
        selected={viewingCurrent ? undefined : step} options={rollback} dismiss={() => setRollbackOpen(false)} />}
      <div className={css.main} data-editing={editing} inert={busy || undefined} aria-busy={busy}>
        <StageFields step={step} draft={shown} edit={editing ? patch : undefined} />
        <aside>
          <Stack gap={editing ? 'sm' : 'md'} className={css.checklist} data-editing={editing}>
            <Group justify="space-between" wrap="nowrap">
              <Group gap={8} wrap="nowrap">
                {editing && <Icon path={mdiClipboardListOutline} size={0.88} aria-hidden />}
                <Text fw={600}>{text('确认事项', 'Checklist')}</Text>
              </Group>
              {editing ? <Badge variant="light" size="lg">{confirmed} / {step.tasks.length}</Badge>
                : <Text size="sm" c="dimmed">{confirmed} / {step.tasks.length}</Text>}
            </Group>
            <Progress size={editing ? 6 : 5} value={step.tasks.length ? confirmed / step.tasks.length * 100 : 100}
              aria-label={text('事项完成进度', 'Checklist progress')} />
            <Stack gap={editing ? 0 : 'md'}>
              {step.tasks.map((task) => <Checkbox key={task} label={stageText(task)} checked={shown.completedTasks.includes(task)} disabled={!editing}
                classNames={editing ? { root: css.task, inner: css.taskBox, labelWrapper: css.taskCopy, label: css.taskLabel } : undefined}
                iconColor="var(--app-filled-foreground)" onChange={(event) => {
                  const checked = event.currentTarget.checked
                  patch({ completedTasks: step.tasks.filter((name) => name === task ? checked : shown.completedTasks.includes(name)) })
                }} />)}
            </Stack>
          </Stack>
          {view === 5 && <Stack mt="md" gap={6}>
            <Text size="sm">{quote?.status === 'approved' ? text('报价已通过审批', 'Quote approved') : text('完结前须通过报价审批', 'An approved quote is required to close.')}</Text>
            <Button variant="default" onClick={onQuote}>{editing && !quote ? text('编制报价', 'Prepare quote') : text('查看报价', 'View quote')}</Button>
          </Stack>}
        </aside>
      </div>
      {feedback}
      {editing && <Group justify="space-between" className={css.commands}>
        {hint && <Group gap={8} role="status" wrap="nowrap" className={css.hint} data-ready={ready}>
          <Icon path={ready ? mdiCheckCircleOutline : mdiInformationOutline} size={0.8} aria-hidden />
          <Text size="sm">{hint}</Text>
        </Group>}
        <Group gap="xs" className={css.stageButtons}>
          <Button variant={ready ? 'default' : 'filled'} leftSection={<Icon path={mdiContentSaveOutline} size={0.8} aria-hidden />}
            onClick={() => update(false)} loading={busy && dirty} disabled={conflict || !dirty}>
            {text('保存阶段', 'Save progress')}</Button>
          <Button rightSection={<Icon path={fifth ? mdiFlagOutline : mdiArrowRight} size={0.8} aria-hidden />} disabled={!ready}
            loading={busy && !dirty} onClick={() => fifth ? onCloseProject() : update(true)}>
            {fifth ? text('登记完结', 'Close project') : text('进入下一阶段', 'Next stage')}</Button>
        </Group>
      </Group>}
    </Stack>}
  </div>
}
