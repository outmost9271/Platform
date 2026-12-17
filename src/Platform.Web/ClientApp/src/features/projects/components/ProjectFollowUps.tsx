import { Group, Stack, Text, Textarea } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useState, type FormEvent } from 'react'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { FormActions } from '@Components/ui/FormActions'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { useProjectMutation } from '../hooks/ProjectMutation'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { formatDateTime, getBusinessToday } from '@Shared/utils/businessDate'
import { writeProjects, type ProjectDetail, type ProjectFollowUp } from '../api/projectApi'
import css from './Journey.module.css'

export function FollowUpList({ records }: { records: ProjectFollowUp[] }) {
  const text = useBilingualText()
  if (!records.length) return <Empty appearance="panel" title={text('暂无跟进记录', 'No follow-ups yet')} />
  return <RecordList aria-label={text('跟进记录', 'Follow-ups')}>
    {records.map((item) => <RecordListItem key={item.id}>
      <Stack gap="xs" w="100%" miw={0}>
        <Group gap="sm">
          <Text component="time" dateTime={item.date} fw={600}>{item.date}</Text>
          <Text size="sm" c="dimmed">{item.userName} · {text('录入于', 'Recorded at')} {formatDateTime(item.createdAt)}</Text>
        </Group>
        <Text className={css.prose}>{item.content}</Text>
        {item.nextPlan && <Text className={css.prose}>
          <Text span c="dimmed">{text('下一步计划：', 'Next steps: ')}</Text>{item.nextPlan}
        </Text>}
      </Stack>
    </RecordListItem>)}
  </RecordList>
}

export function AddFollowUp({ project, token, onChange, onClose }: {
  project: ProjectDetail
  token: string
  onChange: (next: ProjectDetail) => void
  onClose: () => void
}) {
  const text = useBilingualText()
  const [initialDate] = useState(getBusinessToday)
  const [date, setDate] = useState<string | null>(initialDate)
  const [content, setContent] = useState('')
  const [nextPlan, setNextPlan] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const { run, busy, feedback, conflict } = useProjectMutation(project, onChange)
  const { confirmLeave } = useWorkspaceGuard(Boolean(date !== initialDate || content || nextPlan || conflict), busy)
  const cancel = () => confirmLeave(onClose)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || conflict) return
    setSubmitted(true)
    if (!date || !content.trim()) {
      const form = event.currentTarget
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    void run(async () => {
      const next = await writeProjects<ProjectDetail>(`/${project.id}/follow-ups`, {
        version: project.version, date, content: content.trim(), nextPlan: nextPlan.trim(),
      }, token)
      onChange(next)
      notifications.show({ color: 'teal', message: text('跟进记录已保存', 'Follow-up saved') })
    })
  }

  return <DraggableModal opened onClose={cancel} busy={busy} title={text('新增跟进', 'Add follow-up')} size="lg">
    <form noValidate onSubmit={submit}>
      <Stack gap="md">
        <WorkDatePickerInput inDialog required clearable label={text('跟进日期', 'Follow-up date')} value={date} onChange={setDate}
          error={submitted && !date ? text('请选择跟进日期', 'Choose a follow-up date') : undefined} />
        <Textarea data-autofocus required autosize minRows={4} maxRows={10} maxLength={4000} label={text('跟进内容', 'Follow-up details')}
          value={content} onChange={(event) => setContent(event.currentTarget.value)}
          error={submitted && !content.trim() ? text('请填写跟进内容', 'Enter follow-up details') : undefined} />
        <Textarea autosize minRows={2} maxRows={6} maxLength={4000} label={text('下一步计划', 'Next steps')}
          placeholder={text('选填', 'Optional')} value={nextPlan} onChange={(event) => setNextPlan(event.currentTarget.value)} />
        {feedback}
        <FormActions cancelLabel={text('取消', 'Cancel')} submitLabel={text('保存', 'Save')} onCancel={cancel} saving={busy} submitDisabled={conflict} />
      </Stack>
    </form>
  </DraggableModal>
}
