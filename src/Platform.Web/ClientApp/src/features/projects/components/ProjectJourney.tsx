import { Badge, Button, Checkbox, Group, Progress, Stack, Text, Textarea, Title, UnstyledButton } from '@mantine/core'
import { useWindowEvent } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import { mdiArrowRight, mdiCheck, mdiFlagOutline, mdiKeyboardReturn, mdiLockOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useLayoutEffect, useRef, useState } from 'react'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { useStageText } from '../model/projectLabels'
import { useProjectMutation } from '../hooks/useProjectMutation'
import { stageCommand, stageDraft, stageGaps, type StageDraft } from '../model/workflow'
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
  const first = step.number === 1
  const dateField = useRef<HTMLButtonElement>(null)
  useWindowEvent('resize', () => {
    // Mantine hides the calendar when its trigger leaves the viewport.
    const field = dateField.current
    if (field?.ariaExpanded === 'true') field.scrollIntoView({ block: 'nearest' })
  })
  const labels = first ? [text('客户需求', 'Customer needs'), text('预算或资金情况', 'Budget or funding')] : step.fields
  return <Stack gap="lg">
    {labels.map((label, index) => {
      const value = first ? (index === 0 ? draft.requirement : draft.budget) : draft.fields[label]
      if (!edit) return <div key={label}>
        <Text size="sm" c="dimmed" mb={6}>{stageText(label)}</Text>
        <Text className={css.prose}>{value || '—'}</Text>
      </div>
      return <Textarea key={label} label={stageText(label)} value={value} required autosize minRows={first && index === 0 ? 5 : 3} maxRows={10}
        placeholder={first ? index === 0 ? text('客户遇到了什么问题？希望达到什么目标？', 'Describe the problem and expected outcome')
          : text('记录预算范围、资金来源或待确认事项', 'Budget range, funding source or open questions') : undefined}
        maxLength={first && index === 1 ? 2000 : 4000} onChange={(event) => {
          const next = event.currentTarget.value
          edit(first ? index === 0 ? { requirement: next } : { budget: next } : { fields: { ...draft.fields, [label]: next } })
        }} />
    })}
    {first && (edit ? <WorkDatePickerInput ref={dateField} label={text('预计推进时间', 'Target date')} required clearable
      value={draft.expectedDate} onChange={(expectedDate) => edit({ expectedDate })} /> :
      <div><Text c="dimmed" size="sm">{text('预计推进时间', 'Target date')}</Text><Text>{draft.expectedDate || '—'}</Text></div>)}
  </Stack>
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
  const locked = dirty || busy || conflict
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

  function update(advance: boolean) {
    if (!editing || conflict || (advance && !ready)) return
    void run(async () => {
      const next = await writeProjects<ProjectDetail>(`/${project.id}/${advance ? 'advance' : 'stage'}`,
        advance ? { version: project.version } : stageCommand(project, draft), meta.requestToken, advance ? 'post' : 'put')
      onChange(next)
      notifications.show({ color: 'teal', message: advance ? text(`已进入${meta.stages[next.stage - 1].name}`, 'Stage advanced') : text('阶段信息已保存', 'Progress saved') })
    })
  }

  return <div className={css.journey}>
    <nav className={css.timeline} aria-label={text('项目阶段', 'Project stages')}>
      {[...meta.stages, { number: 6, name: text('项目完结', 'Close project') }].map(({ number, name: label }) => {
        const future = number > project.stage
        const done = closed || number < project.stage
        return <UnstyledButton key={number} className={css.step} data-active={number === view} data-done={done}
          aria-pressed={number === view} aria-current={number === project.stage ? 'step' : undefined}
          disabled={future || busy} onClick={() => setView(number)}>
          <span className={css.node}>{done ? <Icon path={mdiCheck} size={0.72} /> : number === 6 ? <Icon path={mdiFlagOutline} size={0.72} /> : number}</span>
          <span>{stageText(label)}</span>
          {number === project.stage && !closed && <span className={css.now}>{text('当前', 'Now')}</span>}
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
      <Group gap="sm">
        <Title order={2} fz="var(--app-section-title-size)">{stageText(step.name)}</Title>
        {!editing && <Badge color="gray" leftSection={<Icon path={mdiLockOutline} size={0.58} />}>{text('只读', 'Read only')}</Badge>}
        {dirty && viewingCurrent && <Text size="xs" c="dimmed">{text('未保存', 'Unsaved')}</Text>}
        {!viewingCurrent && <Button variant="light" size="compact-sm" leftSection={<Icon path={mdiKeyboardReturn} size={0.72} aria-hidden />}
          onClick={() => setView(project.stage)}>
          {closed ? text('返回完结结果', 'Back to result') : text('返回当前阶段', 'Back to current stage')}</Button>}
      </Group>
      <div className={css.main} inert={busy || undefined} aria-busy={busy}>
        <StageFields step={step} draft={shown} edit={editing ? patch : undefined} />
        <aside>
          <Stack gap="md" className={css.checklist}>
            <Group justify="space-between"><Text fw={600}>{text('确认事项', 'Checklist')}</Text>
              <Text size="sm" c="dimmed">{step.tasks.length - gaps.tasks} / {step.tasks.length}</Text></Group>
            <Progress size={5} value={step.tasks.length ? (step.tasks.length - gaps.tasks) / step.tasks.length * 100 : 100} aria-label={text('事项完成进度', 'Checklist progress')} />
            {step.tasks.map((task) => <Checkbox key={task} label={stageText(task)} checked={shown.completedTasks.includes(task)} disabled={!editing}
              onChange={(event) => {
                const checked = event.currentTarget.checked
                patch({ completedTasks: step.tasks.filter((name) => name === task ? checked : shown.completedTasks.includes(name)) })
              }} />)}
          </Stack>
          {view === 5 && <Stack mt="md" gap={6}>
            <Text size="sm">{quote?.status === 'approved' ? text('报价已通过审批', 'Quote approved') : text('完结前须通过报价审批', 'An approved quote is required to close.')}</Text>
            <Button variant="default" onClick={onQuote}>{editing && !quote ? text('编制报价', 'Prepare quote') : text('查看报价', 'View quote')}</Button>
          </Stack>}
        </aside>
      </div>
      {feedback}
      {editing && <Group justify="space-between" className={css.commands}>
        <Text size="sm" c="dimmed" role="status">{gaps.fields || gaps.tasks
          ? text(`还需填写 ${gaps.fields} 项信息、确认 ${gaps.tasks} 个事项`, `${gaps.fields} fields and ${gaps.tasks} checks remaining`)
          : dirty ? text('保存后再推进项目', 'Save progress before advancing') : ready ? text('已满足推进条件', 'Ready to proceed') : null}</Text>
        <Group gap="sm">
          <Button variant={ready ? 'default' : 'filled'} onClick={() => update(false)} loading={busy && dirty} disabled={conflict || !dirty}>
            {text('保存阶段', 'Save progress')}</Button>
          <Button rightSection={<Icon path={mdiArrowRight} size={0.78} />} disabled={!ready}
            loading={busy && !dirty} onClick={() => fifth ? onCloseProject() : update(true)}>
            {fifth ? text('登记完结', 'Close project') : text('进入下一阶段', 'Next stage')}</Button>
        </Group>
      </Group>}
    </Stack>}
  </div>
}
