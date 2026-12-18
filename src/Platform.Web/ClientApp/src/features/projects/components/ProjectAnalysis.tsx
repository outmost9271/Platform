import { Badge, Button, Checkbox, Group, Stack, Tabs, Text, Textarea, Title, Tooltip } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiCheckCircleOutline, mdiCircleOutline, mdiInformationOutline, mdiPencilOutline, mdiTextBoxEditOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { FormActions } from '@Shared/ui/FormActions'
import { formatDateTime } from '@Shared/utils/businessDate'
import { readAnalysis, saveAnalysis } from '../api/analysisApi'
import type { ProjectEvent } from '../api/projectApi'
import { useVersionedMutation } from '../hooks/useProjectMutation'
import {
  analysisAnswer, analysisChanged, analysisDraft, analysisGroups, analysisLimit, analysisSummary,
  type AnalysisDraft, type AnalysisGroup, type AnalysisRecord, type Answer,
} from '../model/analysis'
import { useAnalysisLabels } from '../model/analysisLabels'
import css from './ProjectAnalysis.module.css'

type Props = {
  projectId: string
  token: string
  editable: boolean
  refreshId: number
  onLock: (locked: boolean) => void
  onSaved: (event: ProjectEvent) => void
}

function AnalysisField({ field, answer, stamp, change }: {
  field: { title: string; icon: string; guide: string }
  answer: Answer
  stamp?: string
  change?: (next: Answer) => void
}) {
  const text = useBilingualText()
  const id = useId()
  const entered = !!answer.text.trim()
  const status = answer.achieved ? text('已达成', 'Achieved') : entered ? text('已填写', 'Entered') : text('未填写', 'Empty')
  return <section className={css.field} aria-labelledby={id}>
    <Group justify="space-between" gap="xs">
      <Title order={3} id={id} className={css.title}>
        <Icon path={field.icon} size={0.86} aria-hidden />{field.title}
      </Title>
      {change ? <Checkbox label={text('目标已达成', 'Goal achieved')} aria-label={`${field.title} · ${text('目标已达成', 'Goal achieved')}`}
        checked={answer.achieved} disabled={!entered} iconColor="var(--app-filled-foreground)"
        onChange={event => change(analysisAnswer(answer.text, event.currentTarget.checked))} /> :
        <Group gap={6} className={css.status} data-status={answer.achieved ? 'achieved' : entered ? 'entered' : 'empty'}>
          <Icon path={answer.achieved ? mdiCheckCircleOutline : entered ? mdiTextBoxEditOutline : mdiCircleOutline} size={0.72} aria-hidden />
          {status}
        </Group>}
    </Group>
    {change || !entered ? <Text id={`${id}-guide`} size="sm" className={css.guide}>{field.guide}</Text> : null}
    {change ? <Textarea aria-labelledby={id} aria-describedby={`${id}-guide`} autosize minRows={3} maxRows={12}
      classNames={{ input: css.input }} value={answer.text} maxLength={analysisLimit}
      placeholder={text(`填写${field.title}分析`, `Enter your analysis: ${field.title}`)}
      onChange={event => change(analysisAnswer(event.currentTarget.value, answer.achieved))} /> :
      entered && <Text className={css.answer}>{answer.text}</Text>}
    {stamp && !change && <Text className={css.stamp} size="xs">{stamp}</Text>}
  </section>
}

export default function ProjectAnalysis({ projectId, token, editable, refreshId, onLock, onSaved }: Props) {
  const text = useBilingualText()
  const labels = useAnalysisLabels()
  const [active, setActive] = useState<AnalysisGroup>('6')
  const [record, setRecord] = useState<AnalysisRecord>()
  const [draft, setDraft] = useState<AnalysisDraft>()
  const [loadedId, setLoadedId] = useState<number>()
  const reading = loadedId !== refreshId
  const [readError, setReadError] = useState<unknown>()
  const top = useRef<HTMLDivElement>(null)
  const dirty = !!draft && !!record && analysisChanged(draft, record.items)
  const { busy, conflict, run, feedback, clearFeedback } = useVersionedMutation(async () => {
    const next = await readAnalysis(projectId, record?.version)
    setRecord(next)
    setDraft(undefined)
  }, text('分析已更新或项目已完结。刷新会替换本地修改，请核对后再编辑。',
    'The analysis changed or the project closed. Reload to replace local edits with the latest data.'))
  const { confirmLeave } = useWorkspaceGuard(dirty || conflict, busy)
  const locked = dirty || busy || conflict
  useLayoutEffect(() => { onLock(locked); return () => onLock(false) }, [locked, onLock])

  useEffect(() => {
    if (!reading) return
    let current = true
    readAnalysis(projectId).then(next => {
      if (!current) return
      setRecord(next)
      setReadError(undefined)
      setDraft(undefined)
    }).catch(error => {
      if (!current) return
      setReadError(error)
      if (isResourceUnavailable(error)) setRecord(undefined)
    }).finally(() => { if (current) setLoadedId(refreshId) })
    return () => { current = false }
  }, [projectId, reading, refreshId])

  const retry = readError ? <ReadError error={readError} loading={reading} retry={() => setLoadedId(undefined)} /> : null
  if (!record) return retry ?? <WorkspacePending />
  const canEdit = editable && record.canEdit && !record.closed && !readError
  const items = draft ?? record.items
  const summary = analysisSummary(items)
  const explanation = text('W 表示项目决定力是否达成（0 或 1），F 表示关系、技术、商务中已达成的项数（0 到 3）。',
    'W indicates whether the final decision goal is met (0 or 1). F counts goals met in relationships, technology and commercial terms (0 to 3).')

  function cancel() {
    confirmLeave(() => {
      if (conflict) setLoadedId(undefined)
      clearFeedback()
      setDraft(undefined)
    })
  }
  function submit() {
    if (!record || !draft || !dirty || !canEdit || reading || conflict) return
    void run(async () => {
      const next = await saveAnalysis(record, draft, token)
      setRecord(next)
      setDraft(undefined)
      if (next.event) onSaved(next.event)
      notifications.show({ color: 'teal', message: text('项目分析已保存', 'Analysis saved') })
    })
  }

  return <Stack gap={0} ref={top} aria-busy={busy || reading}>
    {retry}
    <div className={css.bar}>
      <WorkspaceToolbar actions={<>
        {dirty && <Badge color="orange">{text('未保存', 'Unsaved')}</Badge>}
        {record.closed ? <Text size="sm" c="var(--project-muted)">{text('项目已完结，仅支持查看', 'Project closed · Read only')}</Text> :
          !draft && record.updatedAt && <Text size="sm" c="var(--project-muted)">{text('最近更新', 'Last updated')} · {record.updatedByName}　{formatDateTime(record.updatedAt)}</Text>}
        {canEdit && (draft ? <FormActions className={css.actions} cancelLabel={text('取消', 'Cancel')} onCancel={cancel}
          submitLabel={text('保存分析', 'Save analysis')} onSubmitClick={submit} saving={busy} cancelDisabled={busy}
          submitDisabled={!dirty || conflict || reading} /> :
          <Button h="var(--app-toolbar-field-size)" disabled={reading} leftSection={<Icon path={mdiPencilOutline} size={0.8} aria-hidden />}
            onClick={() => setDraft(analysisDraft(record.items))}>
            {summary.entered ? text('编辑分析', 'Edit analysis') : text('开始分析', 'Start analysis')}
          </Button>)}
      </>}>
        <Title order={2} fz="var(--app-section-title-size)">{text('项目分析', 'Project analysis')}</Title>
        <Tooltip label={explanation} multiline w={295} events={{ hover: true, focus: true, touch: true }}>
          <span tabIndex={0} className={css.score} aria-description={explanation}>
            {summary.score}<Icon path={mdiInformationOutline} size={0.74} aria-hidden />
          </span>
        </Tooltip>
        <div className={css.totals}>
          <span>{text('已录入', 'Entered')} <b>{summary.entered}</b> / {summary.total}</span>
          <span>{text('已达成', 'Achieved')} <b>{summary.achieved}</b> / {summary.total}</span>
        </div>
      </WorkspaceToolbar>
      {feedback}
    </div>
    <div inert={busy || reading || undefined}>
      <Tabs value={active} onChange={value => {
        if (!value || value === active) return
        setActive(value as AnalysisGroup)
        if (top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView({ block: 'start' })
      }} orientation="vertical" variant="pills" keepMounted={false} className={css.workspace} classNames={{ tabLabel: css.label }}>
        <div className={css.rail}>
          <Group justify="space-between" className={css.caption}>
            <span>{text('分析维度', 'Dimension')}</span><span>{text('达成', 'Met')}</span>
          </Group>
          <Tabs.List aria-label={text('分析维度', 'Analysis dimensions')} className={css.list}>
            {analysisGroups.map(({ code, keys }) => <Tabs.Tab key={code} value={code} className={css.group}
              aria-label={labels.groups[code]} aria-description={text(`已达成 ${summary.counts[code]} / ${keys.length}`, `${summary.counts[code]} of ${keys.length} achieved`)}>
              <span className={css.tabContent}>
                <span className={css.code}>{code}</span>
                <span>{labels.groups[code]}</span>
                <span className={css.count}>{summary.counts[code]} / {keys.length}</span>
              </span>
            </Tabs.Tab>)}
          </Tabs.List>
        </div>
        {analysisGroups.map(({ code, keys }) => <Tabs.Panel key={code} value={code} className={css.panel}>
          {keys.map(key => {
            const saved = record.items[key]
            return <AnalysisField key={key} field={labels.fields[key]} answer={items[key] ?? analysisAnswer('', false)}
              stamp={saved ? `${saved.updatedByName} · ${formatDateTime(saved.updatedAt)}` : undefined}
              change={draft ? next => setDraft({ ...draft, [key]: next }) : undefined} />
          })}
        </Tabs.Panel>)}
      </Tabs>
    </div>
  </Stack>
}
