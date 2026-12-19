import { Alert, Avatar, Badge, Group, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiClockOutline, mdiFlagOutline, mdiMessageTextOutline, mdiNoteTextOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { isForbiddenError, isHttpStatus, isResourceUnavailable } from '@Shared/api/httpError'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { FormActions } from '@Shared/ui/FormActions'
import { RecordList, RecordListItem } from '@Shared/ui/RecordList'
import { useProjectMutation } from '../hooks/useProjectMutation'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useLanguage } from '@Shared/i18n/I18n'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { formatDateTime, getBusinessToday } from '@Shared/utils/businessDate'
import type { ProjectDetail, ProjectFollowUp, ProjectFollowUpOptions, ProjectMetadata } from '../api/projectApi'
import { addProjectFollowUp, ProjectFollowUpVersionError, readProjectFollowUpOptions } from '../public/followUps'
import { ProjectFollowUpFields, ProjectFollowUpSummary, useProjectFollowUpForm } from '../public/ProjectFollowUpFields'
import journey from './Journey.module.css'
import css from './ProjectFollowUps.module.css'

export function FollowUpList({ records, canReadChannels, addAction }: {
  records: ProjectFollowUp[]; canReadChannels: boolean; addAction?: ReactNode
}) {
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
            <ProjectFollowUpSummary item={item} canReadChannels={canReadChannels} />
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

export function AddFollowUp({ project, meta, onChange, onClose, onHideChannels, onUnavailable }: {
  project: ProjectDetail
  meta: ProjectMetadata
  onChange: (next: ProjectDetail) => void
  onClose: () => void
  onHideChannels: () => void
  onUnavailable: (error: unknown) => void
}) {
  const text = useBilingualText()
  const [initialDate] = useState(getBusinessToday)
  const form = useProjectFollowUpForm(initialDate)
  const [picker, setPicker] = useState(false)
  const [revision, setRevision] = useState(0)
  const [rejected, setRejected] = useState(false)
  const [read, setRead] = useState<{ options?: ProjectFollowUpOptions; error?: unknown }>({})
  const { run, busy, feedback, conflict, markConflict } = useProjectMutation(project, onChange, onUnavailable)
  const { confirmLeave, commit } = useWorkspaceGuard(form.dirty || conflict, busy)
  const cancel = () => confirmLeave(onClose)
  const canReadChannels = meta.canReadChannels && project.channels !== null
  const options = read.options?.version === project.version && (canReadChannels || read.options.channels === null) ? read.options : undefined

  useEffect(() => {
    let active = true
    readProjectFollowUpOptions(project.id, project.version, canReadChannels).then((options) => {
      if (!active) return
      setPicker(false)
      if (canReadChannels && options.channels === null) onHideChannels()
      form.reconcile(options)
      setRead({ options })
    }, (error) => {
      if (!active) return
      setPicker(false)
      if (error instanceof ProjectFollowUpVersionError) {
        setRead({})
        markConflict()
      } else if (isResourceUnavailable(error)) onUnavailable(error)
      else setRead({ error })
    })
    return () => { active = false }
  }, [project.id, project.version, meta.canReadChannels, revision])

  function reload() {
    setPicker(false)
    setRead({})
    setRevision((value) => value + 1)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || conflict || !options || !form.validate(options)) return
    void run(async () => {
      setRejected(false)
      try {
        const next = await addProjectFollowUp(project.id, form.draft, options, meta.requestToken)
        commit(() => onChange(next))
        notifications.show({ color: 'teal', message: text('跟进记录已保存', 'Follow-up saved') })
      } catch (error) {
        if (isHttpStatus(error, 400) || isForbiddenError(error)) {
          if (isForbiddenError(error)) onHideChannels()
          setRejected(true)
          reload()
        } else if (isResourceUnavailable(error)) onUnavailable(error)
        else throw error
      }
    })
  }

  return <DraggableModal opened onClose={cancel} busy={busy} closeOnEscape={!picker} closeOnClickOutside={!picker}
    title={text('新增跟进', 'Add follow-up')} size="lg">
    <form noValidate onSubmit={submit}>
      <Stack gap="md" className={journey.editFields}>
        {read.error ? <ReadError error={read.error} retry={reload} /> : options ? <>
          {rejected && <Alert color="orange" role="alert">
            {text('未能保存，请核对最新可选人员和跟进内容后再试。', 'Not saved. Check the available contacts and follow-up details before retrying.')}
          </Alert>}
          <ProjectFollowUpFields form={form} options={options} onPickerChange={setPicker} />
        </> : !conflict && <WorkspacePending />}
        {feedback}
        <FormActions cancelLabel={text('取消', 'Cancel')} submitLabel={text('保存', 'Save')} onCancel={cancel} saving={busy} submitDisabled={conflict || !options} />
      </Stack>
    </form>
  </DraggableModal>
}
