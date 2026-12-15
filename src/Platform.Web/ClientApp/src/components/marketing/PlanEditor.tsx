import { Alert, Button, Group, ScrollArea, SimpleGrid, Stack, Text, TextInput } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Empty } from '@Components/Empty'
import { useMarketGuard, useMarketText } from '@Components/projects/market'
import { formatMoney, getApiErrorMessage, isConflictError } from '@Components/projects/projectApi'
import { FormActions } from '@Components/ui/FormActions'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { RepeatedTextInputs } from '@Components/ui/RepeatedTextInputs'
import { RowAction } from '@Components/ui/RowAction'
import { initialDraft, needsInput, savePlan, sumAmounts, validateDraft, type Period, type Plan, type PlanResponse, type Target, type TargetType } from './plans'
import { PlanGroup, PlanTabs, usePlanGroups, type PlanSelection } from './PlanGroup'
import { TargetPicker } from './TargetPicker'
import classes from './Plans.module.css'

function SelectedTargets({ type, targets, onChoose, onRemove }: {
  type: TargetType; targets: Target[]; onChoose: (button: HTMLButtonElement) => void; onRemove: (id: string) => void
}) {
  const text = useMarketText()
  const project = type === 'project'
  const dimension = project ? 'projects' : 'channels'
  const { label, icon } = usePlanGroups()[dimension]
  const count = targets.length
  return <PlanGroup dimension={dimension} aside={
    <Button type="button" variant="light" aria-haspopup="dialog" onClick={(event) => onChoose(event.currentTarget)}>
      {project ? text('选择项目', 'Select projects') : text('选择渠道', 'Select channels')}
    </Button>
  }>
    {count === 0 ? <Empty appearance="panel" mdiPath={icon}
      title={project ? text('尚未选择项目', 'No projects selected') : text('尚未选择渠道', 'No channels selected')} /> : <>
      <Text size="sm" c="dimmed" role="status">
        {text(`已选 ${count} 项`, `${count} selected`)}
        {project && ` · ${text('商机金额合计', 'Total opportunity amount')} ${formatMoney(sumAmounts(targets))}`}
      </Text>
      <ScrollArea.Autosize mah="max(13rem, 100dvh - 21rem)" offsetScrollbars="y" scrollbarSize={5}>
        <RecordList aria-label={label}>
          {targets.map((item) => <RecordListItem key={item.id} style={{ paddingBlock: 'var(--mantine-spacing-xs)' }}
            actions={<RowAction action="delete" label={text(`移除${item.name}`, `Remove ${item.name}`)} onClick={() => onRemove(item.id)} />}>
            <Group wrap="nowrap" justify="space-between" align="flex-start" py={3}>
              <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{item.name}{item.deleted && text('（已删除）', ' (deleted)')}</Text>
              {project && <Text size="sm" flex="none">{formatMoney(item.amount ?? 0)}</Text>}
            </Group>
          </RecordListItem>)}
        </RecordList>
      </ScrollArea.Autosize>
    </>}
  </PlanGroup>
}

export function PlanEditor({ userId, period, initial, canUseChannels, toolbar, active, onSelect, setEditor, onSaved, reload }: PlanSelection & {
  userId: string; period: Period; initial: PlanResponse; canUseChannels: boolean
  toolbar: ReactNode; setEditor: (snapshot: PlanResponse | undefined) => void
  onSaved: (plan: Plan) => void; reload: () => Promise<void>
}) {
  const text = useMarketText()
  const [original] = useState(() => initialDraft(initial.plan))
  const [draft, setDraft] = useState(original)
  const [picker, setPicker] = useState<TargetType>()
  const trigger = useRef<HTMLButtonElement>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const countField = useRef<HTMLInputElement>(null)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const weekly = period.kind === 'week'
  const pending = initial.plan && needsInput(initial.plan)
  const title = pending ? (weekly ? text('填写周计划', 'Fill weekly plan') : text('填写月计划', 'Fill monthly plan'))
    : weekly ? text('编辑周计划', 'Edit weekly plan') : text('编辑月计划', 'Edit monthly plan')
  const errors = validateDraft(draft)
  const dirty = JSON.stringify(draft) !== JSON.stringify(original)
  const { confirmLeave } = useMarketGuard(dirty, busy)
  // Only focus on entry. Keyboard navigation between tabs must keep focus on the tab.
  useLayoutEffect(() => { countField.current?.focus() }, [])
  // Keep a draft tied to the version the user started filling, even after a background refresh.
  useLayoutEffect(() => {
    if (pending) setEditor(dirty || picker || busy || conflict ? initial : undefined)
  }, [pending, initial, dirty, picker, busy, conflict, setEditor])

  function choose(type: TargetType, button: HTMLButtonElement) {
    trigger.current = button
    setPicker(type)
  }
  function closePicker() {
    setPicker(undefined)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  function cancel() {
    if (picker) return
    confirmLeave(() => {
      setDraft(original)
      setSubmitted(false)
      setError('')
      setConflict(false)
      setEditor(undefined)
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current || conflict || picker) return
    setSubmitted(true)
    setError('')
    if (errors.count || errors.amount || errors.tasks.some(Boolean)) {
      const form = event.currentTarget
      onSelect(errors.count || errors.amount ? 'opportunities' : 'tasks')
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    locked.current = true
    setBusy(true)
    try {
      const saved = await savePlan(period, initial, draft)
      onSaved(saved)
      notifications.show({ color: 'teal', message: text('计划已保存', 'Plan saved') })
    } catch (reason) {
      if (isConflictError(reason)) setConflict(true)
      else setError(getApiErrorMessage(reason, text('未能确认保存结果，请核对或重试。', 'Could not confirm the save. Check the plan or retry.')))
      requestAnimationFrame(() => feedback.current?.focus())
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  async function refresh() {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    try {
      await reload()
      setEditor(undefined)
    } catch {
      setError(text('无法获取最新计划，请重试。', 'Could not load the latest plan. Please retry.'))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  return <>
    <form noValidate onSubmit={submit} aria-label={title} aria-busy={busy} inert={busy || !!picker || undefined}>
      <Stack gap="lg">
        <Group justify="space-between" gap="sm">
          {toolbar}
          <FormActions className={classes.actions} gap="sm" cancelLabel={pending ? text('清空', 'Clear') : text('取消', 'Cancel')}
            cancelDisabled={Boolean(pending && !dirty && !submitted)} onCancel={cancel}
            submitLabel={weekly ? text('保存周计划', 'Save weekly plan') : text('保存月计划', 'Save monthly plan')}
            saving={busy} submitDisabled={conflict} />
        </Group>
        <div onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && !event.repeat && !event.defaultPrevented) cancel()
        }}>
          <PlanTabs active={active} onSelect={onSelect} caption={text('计划数量', 'Planned')} summaries={{
            opportunities: errors.count || errors.amount ? text('待填写', 'Required') : String(Number(draft.count)),
            projects: String(draft.projects.length),
            channels: canUseChannels ? String(draft.channels.length) : text('无权限', 'Restricted'),
            tasks: errors.tasks.some(Boolean) ? text('待填写', 'Incomplete') : String(draft.tasks.length),
          }}>
            {active === 'opportunities' && <PlanGroup dimension="opportunities">
              <SimpleGrid cols={2} maw={720}>
                <TextInput ref={countField} required inputMode="numeric" label={text('商机数量', 'Opportunity count')}
                  value={draft.count} onChange={(event) => setDraft({ ...draft, count: event.currentTarget.value })}
                  error={submitted && errors.count && text('请输入 0 至 999999 的整数', 'Enter an integer from 0 to 999999')} />
                <TextInput required inputMode="decimal" label={text('商机金额（元）', 'Opportunity amount (CNY)')}
                  value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.currentTarget.value })}
                  error={submitted && errors.amount && text('请输入 0 至 9999999999.99 的金额，最多两位小数', 'Enter 0–9999999999.99 with up to two decimal places')} />
              </SimpleGrid>
              <Text size="sm" c="dimmed">{text('按周期内新建且由我负责的项目统计数量和商机金额。', 'Counts projects created in this period that you own, and their opportunity amounts.')}</Text>
            </PlanGroup>}
            {active === 'projects' && <SelectedTargets type="project" targets={draft.projects} onChoose={(button) => choose('project', button)}
              onRemove={(id) => setDraft({ ...draft, projects: draft.projects.filter((item) => item.id !== id) })} />}
            {active === 'channels' && (canUseChannels ? <SelectedTargets type="channel" targets={draft.channels} onChoose={(button) => choose('channel', button)}
              onRemove={(id) => setDraft({ ...draft, channels: draft.channels.filter((item) => item.id !== id) })} />
              : <PlanGroup dimension="channels">
                <Text size="sm" c="dimmed">{text('当前账号没有渠道管理权限，不能调整渠道工作。', 'Channel access is required to change channel targets.')}</Text>
              </PlanGroup>)}
            {active === 'tasks' && <PlanGroup dimension="tasks">
              <ScrollArea.Autosize mah="max(13rem, 100dvh - 18rem)" offsetScrollbars="y" scrollbarSize={5}>
                <RepeatedTextInputs label={text('其他工作', 'Other work')} count={draft.tasks.length} maxItems={50} canRemove
                  addLabel={text('添加任务', 'Add task')} removeLabel={text('移除任务', 'Remove task')}
                  onAdd={() => setDraft({ ...draft, tasks: [...draft.tasks, { title: '', completed: false }] })}
                  onRemove={(index) => setDraft({ ...draft, tasks: draft.tasks.filter((_, i) => i !== index) })}
                  inputProps={(index) => ({
                    required: true, 'aria-label': text(`任务 ${index + 1}`, `Task ${index + 1}`), maxLength: 200,
                    placeholder: text('填写任务内容', 'Enter a task'), value: draft.tasks[index].title,
                    error: submitted && errors.tasks[index] && text('请填写任务内容', 'Enter a task'),
                    onChange: (event) => {
                      const title = event.currentTarget.value
                      setDraft({ ...draft, tasks: draft.tasks.map((task, i) => i === index ? { ...task, title } : task) })
                    },
                  })} />
              </ScrollArea.Autosize>
            </PlanGroup>}
          </PlanTabs>
        </div>
        {(error || conflict) && <Stack gap="xs" ref={feedback} tabIndex={-1}>
          {conflict && <Alert color="orange" role="alert">
            {text('计划已被修改。请核对最新版本后再编辑。', 'This plan has changed. Review the latest version before editing.')}
            <Button type="button" variant="subtle" color="red" onClick={() => confirmLeave(() => void refresh())}>
              {text('重新加载计划', 'Reload plan')}
            </Button>
          </Alert>}
          {error && <Alert color="red" role="alert">{error}</Alert>}
        </Stack>}
      </Stack>
    </form>
    {picker && <TargetPicker type={picker} userId={userId} value={picker === 'project' ? draft.projects : draft.channels}
      originalProjects={original.projects} onCancel={closePicker} onConfirm={(targets) => {
        setDraft({ ...draft, [picker === 'project' ? 'projects' : 'channels']: targets })
        closePicker()
      }} />}
  </>
}
