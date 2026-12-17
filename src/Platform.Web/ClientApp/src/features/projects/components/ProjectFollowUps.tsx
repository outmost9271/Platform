import { Avatar, Badge, Group, Stack, Text, Textarea, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiClockOutline, mdiFlagOutline, mdiMessageTextOutline, mdiNoteTextOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { FormActions } from '@Shared/ui/FormActions'
import { RecordList, RecordListItem } from '@Shared/ui/RecordList'
import { useProjectMutation } from '../hooks/useProjectMutation'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useLanguage } from '@Shared/i18n/I18n'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { formatDateTime, getBusinessToday } from '@Shared/utils/businessDate'
import { writeProjects, type ProjectDetail, type ProjectFollowUp } from '../api/projectApi'
import journey from './Journey.module.css'
import css from './ProjectFollowUps.module.css'

export function FollowUpList({ records, addAction }: { records: ProjectFollowUp[]; addAction?: ReactNode }) {
  const text = useBilingualText()
  const { language } = useLanguage()
  const title = text('跟进记录', 'Follow-ups')
  const weekday = new Intl.DateTimeFormat(language, { weekday: 'long', timeZone: 'UTC' })
  return <Stack gap="lg">
    <WorkspaceToolbar actions={addAction}>
      <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
      <Text size="sm" c="var(--project-muted)">{text(`共 ${records.length} 条`, `${records.length} total`)}</Text>
    </WorkspaceToolbar>
    {!records.length ? <Empty appearance="panel" mdiPath={mdiNoteTextOutline} title={text('暂无跟进记录', 'No follow-ups yet')}
      description={addAction ? text('点击「新增跟进」，记录沟通内容和下一步计划。', 'Add a follow-up to record the discussion and next steps.') : undefined} /> :
      <RecordList aria-label={title} className={css.timeline}>
        {records.map((item, index) => <RecordListItem key={item.id} className={css.entry}>
          <div className={css.date}>
            <time dateTime={item.date}>{item.date}</time>
            <Group gap="xs" justify="flex-end">
              {index === 0 && <Badge variant="light" size="sm">{text('最新', 'Latest')}</Badge>}
              <span>{weekday.format(new Date(item.date))}</span>
            </Group>
          </div>
          <span className={css.marker} aria-hidden />
          <Stack gap="sm" className={css.details}>
            <Group gap="xs" justify="space-between">
              <Group gap="xs" wrap="nowrap" miw={0}>
                <Avatar size={32} aria-hidden>{Array.from(item.userName)[0]}</Avatar>
                <Text fw={600}>{item.userName}</Text>
              </Group>
              <Group gap={6} className={css.recorded} wrap="nowrap">
                <Icon path={mdiClockOutline} size={0.72} aria-hidden />
                <span>{text('录入于', 'Recorded at')} {formatDateTime(item.createdAt)}</span>
              </Group>
            </Group>
            <dl className={css.fields}>
              <dt><Icon path={mdiMessageTextOutline} size={0.78} aria-hidden />{text('跟进内容', 'Follow-up')}</dt>
              <dd className={journey.prose}>{item.content}</dd>
              {item.nextPlan && <>
                <dt><Icon path={mdiFlagOutline} size={0.78} color="var(--mantine-color-anchor)" aria-hidden />{text('下一步计划', 'Next steps')}</dt>
                <dd className={journey.prose}>{item.nextPlan}</dd>
              </>}
            </dl>
          </Stack>
        </RecordListItem>)}
      </RecordList>}
  </Stack>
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
      <Stack gap="md" className={journey.editFields}>
        <WorkDatePickerInput inDialog required clearable label={text('跟进日期', 'Follow-up date')} value={date} onChange={setDate}
          error={submitted && !date ? text('请选择跟进日期', 'Choose a follow-up date') : undefined} />
        <Textarea data-autofocus required autosize minRows={4} maxRows={10} maxLength={4000} label={text('跟进内容', 'Follow-up details')}
          placeholder={text('记录本次沟通的重点、客户反馈和进展', 'Summarize the discussion, customer feedback and progress')}
          value={content} onChange={(event) => setContent(event.currentTarget.value)}
          error={submitted && !content.trim() ? text('请填写跟进内容', 'Enter follow-up details') : undefined} />
        <Textarea autosize minRows={2} maxRows={6} maxLength={4000} label={text('下一步计划', 'Next steps')}
          placeholder={text('选填，记录后续行动和时间安排', 'Optional: note the next actions and dates')}
          value={nextPlan} onChange={(event) => setNextPlan(event.currentTarget.value)} />
        {feedback}
        <FormActions cancelLabel={text('取消', 'Cancel')} submitLabel={text('保存', 'Save')} onCancel={cancel} saving={busy} submitDisabled={conflict} />
      </Stack>
    </form>
  </DraggableModal>
}
