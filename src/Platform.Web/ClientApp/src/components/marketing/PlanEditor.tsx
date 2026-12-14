import { Alert, Button, Group, ScrollArea, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useRef, useState, type FormEvent } from 'react'
import { DraggableModal } from '@Components/DraggableModal'
import { useMarketGuard, useMarketText } from '@Components/projects/market'
import { formatMoney, getApiErrorMessage, isConflictError } from '@Components/projects/projectApi'
import { FormActions } from '@Components/ui/FormActions'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { RepeatedTextInputs } from '@Components/ui/RepeatedTextInputs'
import { RowAction } from '@Components/ui/RowAction'
import { initialDraft, savePlan, sumAmounts, validateDraft, type Period, type Plan, type PlanResponse, type Target, type TargetType } from './plans'
import { TargetPicker } from './TargetPicker'

function SelectedTargets({ type, targets, restoreFocus, onChoose, onRemove }: {
  type: TargetType; targets: Target[]; restoreFocus: boolean; onChoose: () => void; onRemove: (id: string) => void
}) {
  const text = useMarketText()
  const project = type === 'project'
  const title = project ? text('项目推进', 'Project progress') : text('渠道工作', 'Channel work')
  const count = targets.length
  return <Stack gap="xs">
    <Group justify="space-between">
      <Group gap="sm">
        <Title order={3} size="md">{title}</Title>
        <Text size="sm" c="dimmed" role="status">
          {text(`已选 ${count} 项`, `${count} selected`)}{project && ` · ${formatMoney(sumAmounts(targets))}`}
        </Text>
      </Group>
      <Button type="button" variant="light" aria-haspopup="dialog" data-autofocus={restoreFocus || undefined} onClick={onChoose}>
        {project ? text('选择项目', 'Select projects') : text('选择渠道', 'Select channels')}
      </Button>
    </Group>
    {count > 0 && <ScrollArea.Autosize mah={150} offsetScrollbars scrollbarSize={5}>
      <RecordList aria-label={title}>
        {targets.map((item) => <RecordListItem key={item.id} style={{ paddingBlock: 'var(--mantine-spacing-xs)' }}
          actions={<RowAction action="delete" label={text(`移除${item.name}`, `Remove ${item.name}`)} onClick={() => onRemove(item.id)} />}>
          <Group wrap="nowrap" justify="space-between" align="flex-start" py={3}>
            <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{item.name}{item.deleted && text('（已删除）', ' (deleted)')}</Text>
            {project && <Text size="sm" flex="none">{formatMoney(item.amount ?? 0)}</Text>}
          </Group>
        </RecordListItem>)}
      </RecordList>
    </ScrollArea.Autosize>}
  </Stack>
}

export function PlanEditor({ userId, period, initial, canUseChannels, onClose, onSaved, reload }: {
  userId: string; period: Period; initial: PlanResponse; canUseChannels: boolean
  onClose: () => void; onSaved: (plan: Plan) => void; reload: () => Promise<void>
}) {
  const text = useMarketText()
  const [original] = useState(() => initialDraft(initial.plan))
  const [draft, setDraft] = useState(original)
  const [picker, setPicker] = useState<TargetType>()
  const [lastPicker, setLastPicker] = useState<TargetType>()
  const closePicker = () => {
    setLastPicker(picker)
    setPicker(undefined)
  }
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const weekly = period.kind === 'week'
  const title = initial.plan ? (weekly ? text('编辑周计划', 'Edit weekly plan') : text('编辑月计划', 'Edit monthly plan'))
    : weekly ? text('新建周计划', 'New weekly plan') : text('新建月计划', 'New monthly plan')
  const errors = validateDraft(draft)
  const dirty = JSON.stringify(draft) !== JSON.stringify(original)
  const { confirmLeave } = useMarketGuard(dirty, busy)
  const cancel = () => { if (!picker) confirmLeave(onClose) }
  const feedback = useRef<HTMLDivElement>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current || conflict || picker) return
    setSubmitted(true)
    setError('')
    if (errors.count || errors.amount || errors.tasks.some(Boolean)) {
      const form = event.currentTarget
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
      onClose()
    } catch {
      setError(text('无法获取最新计划，请重试。', 'Could not load the latest plan. Please retry.'))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  return <>
    <DraggableModal opened title={`${title} · ${period.start} – ${period.end}`} size="xl" busy={busy} onClose={cancel}
      trapFocus={!picker} closeOnClickOutside={!picker && !busy} closeOnEscape={!picker && !busy}
      attributes={{ content: { inert: Boolean(picker) || undefined } }}>
      <form noValidate onSubmit={submit}>
        <Stack gap="lg">
          <Stack gap="xs">
            <Title order={3} size="md">{text('商机工作', 'New opportunities')}</Title>
            <SimpleGrid cols={2}>
              <TextInput data-autofocus={!lastPicker || undefined} required inputMode="numeric" label={text('商机数量', 'Opportunity count')}
                value={draft.count} onChange={(event) => setDraft({ ...draft, count: event.currentTarget.value })}
                error={submitted && errors.count && text('请输入 0 至 999999 的整数', 'Enter an integer from 0 to 999999')} />
              <TextInput required inputMode="decimal" label={text('商机金额（元）', 'Opportunity amount (CNY)')}
                value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.currentTarget.value })}
                error={submitted && errors.amount && text('请输入 0 至 9999999999.99 的金额，最多两位小数', 'Enter 0–9999999999.99 with up to two decimal places')} />
            </SimpleGrid>
            <Text size="sm" c="dimmed">{text('按周期内新建且由我负责的项目统计数量和商机金额。', 'Counts projects created in this period that you own, and their opportunity amounts.')}</Text>
          </Stack>
          <SelectedTargets type="project" restoreFocus={lastPicker === 'project'} targets={draft.projects} onChoose={() => setPicker('project')}
            onRemove={(id) => setDraft({ ...draft, projects: draft.projects.filter((item) => item.id !== id) })} />
          {canUseChannels ? <SelectedTargets type="channel" restoreFocus={lastPicker === 'channel'} targets={draft.channels} onChoose={() => setPicker('channel')}
            onRemove={(id) => setDraft({ ...draft, channels: draft.channels.filter((item) => item.id !== id) })} />
            : <Text size="sm" c="dimmed">{text('当前账号没有渠道管理权限，不能调整渠道工作。', 'Channel access is required to change channel targets.')}</Text>}
          <Stack gap="xs">
            <Title order={3} size="md">{text('其他工作', 'Other work')}</Title>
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
          </Stack>
          {(error || conflict) && <Stack gap="xs" ref={feedback} tabIndex={-1}>
            {conflict && <Alert color="orange" role="alert">
              {text('该周期已有计划或计划已被修改。请核对最新版本后再编辑。', 'This plan already exists or has changed. Review the latest version before editing.')}
              <Button type="button" variant="subtle" color="red" onClick={() => confirmLeave(() => void refresh())}>
                {text('重新加载计划', 'Reload plan')}
              </Button>
            </Alert>}
            {error && <Alert color="red" role="alert">{error}</Alert>}
          </Stack>}
          <FormActions cancelLabel={text('取消', 'Cancel')} submitLabel={text('保存', 'Save')} onCancel={cancel}
            saving={busy} submitDisabled={conflict} />
        </Stack>
      </form>
    </DraggableModal>
    {picker && <TargetPicker type={picker} userId={userId} value={picker === 'project' ? draft.projects : draft.channels}
      originalProjects={original.projects} onCancel={closePicker} onConfirm={(targets) => {
        setDraft({ ...draft, [picker === 'project' ? 'projects' : 'channels']: targets })
        closePicker()
      }} />}
  </>
}
