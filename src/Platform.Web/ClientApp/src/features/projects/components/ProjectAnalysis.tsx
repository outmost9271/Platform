import { Badge, Group, Stack, Switch, Table, Text, Textarea, Title, Tooltip } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiInformationOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useId, useLayoutEffect, useState } from 'react'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { FormActions } from '@Shared/ui/FormActions'
import { formatDateTime } from '@Shared/utils/businessDate'
import { readAnalysis, saveAnalysis } from '../api/analysisApi'
import type { ProjectEvent } from '../api/projectApi'
import { useVersionedMutation } from '../hooks/useProjectMutation'
import {
  analysisAnswer, analysisChanged, analysisDimensions, analysisDraft, analysisLimit, analysisSummary, strategyKeys,
  type AnalysisDraft, type AnalysisKey, type AnalysisRecord, type Answer,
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

function AnalysisField({ field, answer, saved, change, fullWidth }: {
  field: { title: string; guide: string }
  answer: Answer
  saved: AnalysisRecord['items'][AnalysisKey]
  change?: (next: Answer) => void
  fullWidth: boolean
}) {
  const text = useBilingualText()
  const id = useId()
  const entered = !!answer.text.trim()
  const goal = text('目标已达成', 'Goal achieved')
  const label = <Tooltip multiline w={320} position="top-start" events={{ hover: true, focus: true, touch: true }}
    label={<>{field.guide}{saved && <div className={css.stamp}>{saved.updatedByName} · {formatDateTime(saved.updatedAt)}</div>}</>}>
    <span id={id} tabIndex={0} className={css.label} aria-description={field.guide}>
      {field.title}<Icon path={mdiInformationOutline} size={0.68} aria-hidden />
    </span>
  </Tooltip>
  const content = change ? <Textarea aria-labelledby={id} aria-description={field.guide} autosize minRows={fullWidth ? 3 : 2} maxRows={12}
    value={answer.text} maxLength={analysisLimit} placeholder={fullWidth ? field.guide : text('请录入', 'Enter details')}
    onChange={event => change(analysisAnswer(event.currentTarget.value, answer.achieved))} /> :
    <Text size="sm" className={css.answer} c={entered ? undefined : 'dimmed'}>{entered ? answer.text : '—'}</Text>
  const status = change ? <Switch aria-label={`${field.title} · ${goal}`} label={fullWidth ? goal : undefined} labelPosition="left"
    checked={answer.achieved} disabled={!entered} onChange={event => change(analysisAnswer(answer.text, event.currentTarget.checked))} /> :
    <Text size="sm" c={answer.achieved ? 'var(--mantine-color-anchor)' : 'dimmed'}>
      {answer.achieved ? text('已达成', 'Achieved') : entered ? text('未达成', 'Not achieved') : text('未填写', 'Empty')}
    </Text>

  if (fullWidth) return <section aria-labelledby={id}>
    <Group justify="space-between" gap="xs" mb="xs">{label}{status}</Group>
    {content}
  </section>
  return <>
    <Table.Th scope="row" className={css.factor}>{label}</Table.Th>
    <Table.Td className={table.full}>{content}</Table.Td>
    <Table.Td className={css.goal}><Group justify="center">{status}</Group></Table.Td>
  </>
}

export default function ProjectAnalysis({ projectId, token, editable, refreshId, onLock, onSaved }: Props) {
  const text = useBilingualText()
  const labels = useAnalysisLabels()
  const [record, setRecord] = useState<AnalysisRecord>()
  const [draft, setDraft] = useState<AnalysisDraft>()
  const [loadedId, setLoadedId] = useState<number>()
  const reading = loadedId !== refreshId
  const [readError, setReadError] = useState<unknown>()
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
  const explanation = text('W 表示赢单目标是否达成（0 或 1），F 表示客户关系、技术方案、商务策略中已达成的项数（0 到 3）。',
    'W indicates whether the win objective is met (0 or 1). F counts goals met in customer relationships, technical solution and commercial strategy (0 to 3).')

  const field = (key: AnalysisKey, fullWidth = false) => <AnalysisField key={key} fullWidth={fullWidth}
    field={labels.fields[key]} answer={items[key] ?? analysisAnswer('', false)} saved={record.items[key]}
    change={canEdit ? next => setDraft(previous => ({ ...(previous ?? analysisDraft(record.items)), [key]: next })) : undefined} />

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

  const title = text('项目分析（C631S）', 'Project analysis (C631S)')
  return <Stack gap="sm" className={css.analysis} aria-busy={busy || reading}>
    {retry}
    <WorkspaceToolbar actions={record.closed ? <Text size="sm" c="dimmed">{text('项目已完结，仅支持查看', 'Project closed · Read only')}</Text> :
      record.updatedAt && <Text size="sm" c="dimmed">{text('最近更新', 'Last updated')} · {record.updatedByName}　{formatDateTime(record.updatedAt)}</Text>}>
      <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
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
    <Stack gap="lg" inert={busy || reading || undefined}>
      <div className={table.regular}>
        <BusinessTable aria-label={title} className={css.matrix} layout="fixed" verticalSpacing={8} stickyHeader>
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" w="13%">{text('分析维度', 'Dimension')}</Table.Th>
            <Table.Th scope="col" w="15%">{text('分析要素', 'Factor')}</Table.Th>
            <Table.Th scope="col">{text('信息录入', 'Details')}</Table.Th>
            <Table.Th scope="col" w="12%" ta="center">{text('目标是否达成', 'Goal achieved')}</Table.Th>
          </Table.Tr></Table.Thead>
          {analysisDimensions.map(({ code, keys }) => <Table.Tbody key={code}>
            {keys.map((key, index) => <Table.Tr key={key}>
              {index === 0 && <Table.Th scope="rowgroup" rowSpan={keys.length} className={css.dimension}>{labels.groups[code]}</Table.Th>}
              {field(key)}
            </Table.Tr>)}
          </Table.Tbody>)}
        </BusinessTable>
      </div>
      {strategyKeys.map(key => field(key, true))}
    </Stack>
    {canEdit && <Stack gap="xs" className={css.commands}>
      {feedback}
      <Group justify="flex-end">
        {dirty && <Badge color="orange">{text('未保存', 'Unsaved')}</Badge>}
        <FormActions cancelLabel={text('取消修改', 'Discard edits')} onCancel={cancel} cancelDisabled={busy || reading || (!dirty && !conflict)}
          submitLabel={text('保存分析', 'Save analysis')} onSubmitClick={submit} saving={busy} submitDisabled={!dirty || conflict || reading} />
      </Group>
    </Stack>}
  </Stack>
}
