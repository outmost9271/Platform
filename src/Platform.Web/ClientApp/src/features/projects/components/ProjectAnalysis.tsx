import { Badge, Button, Group, Stack, Switch, Table, Text, Textarea, Title, Tooltip } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiArchiveOutline, mdiHelpCircleOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useId, useLayoutEffect, useState, type ReactNode } from 'react'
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
import type { ProjectDetail, ProjectEvent, ProjectMetadata } from '../api/projectApi'
import { useVersionedMutation } from '../hooks/useProjectMutation'
import {
  analysisAnswer, analysisChanged, analysisDraft, analysisLimit, analysisSections, analysisSummary,
  type AnalysisDraft, type AnalysisRecord, type Answer,
} from '../model/analysis'
import { useAnalysisLabels } from '../model/analysisLabels'
import { AnalysisHistory } from './AnalysisHistory'
import { AnalysisOverview, AnalysisScore } from './AnalysisOverview'
import css from './ProjectAnalysis.module.css'

type Props = {
  project: ProjectDetail
  meta: ProjectMetadata
  actions: ReactNode
  editable: boolean
  refreshId: number
  onLock: (locked: boolean) => void
  onSaved: (event: ProjectEvent) => void
}

function AnalysisField({ field, answer, change, rows, stamp }: {
  field: { title: string; guide: string; goal: string; placeholder?: string }
  answer: Answer
  change?: (next: Answer) => void
  rows: number
  stamp?: string
}) {
  const text = useBilingualText()
  const id = useId()
  const entered = !!answer.text.trim()
  return <>
    <Table.Th scope="row" className={css.factor}>
      <strong id={id}>{field.title}</strong>
      <Text id={`${id}-guide`} size="sm" c="dimmed" className={css.guide}>{field.guide}</Text>
    </Table.Th>
    <Table.Td className={table.full}>
      {change ? <Textarea aria-labelledby={id} aria-describedby={`${id}-guide`} autosize minRows={rows} maxRows={12}
        value={answer.text} maxLength={analysisLimit} placeholder={field.placeholder ?? text('请录入', 'Enter details')}
        onChange={event => change(analysisAnswer(event.currentTarget.value, answer.achieved))} /> :
        <Text size="sm" className={css.answer}>{entered ? answer.text : '—'}</Text>}
      {stamp && <Text size="xs" c="dimmed" mt={4}>{stamp}</Text>}
    </Table.Td>
    <Table.Td className={css.goal}>
      <Group justify="center" wrap="nowrap" gap="xs">
        {change ? <Switch aria-label={`${field.title} · ${text('目标是否达成', 'Goal achieved')}`} aria-description={field.goal}
          checked={answer.achieved} disabled={!entered} onChange={event => change(analysisAnswer(answer.text, event.currentTarget.checked))} /> :
          <Text size="sm" c={answer.achieved ? 'var(--mantine-color-anchor)' : 'dimmed'}>
            {answer.achieved ? text('已达成', 'Achieved') : entered ? text('未达成', 'Not achieved') : text('未填写', 'Empty')}
          </Text>}
        <Tooltip label={field.goal} multiline w={360} events={{ hover: true, focus: true, touch: true }} styles={{ tooltip: { whiteSpace: 'pre-line' } }}>
          <span tabIndex={0} className={css.help} aria-label={text(`${field.title}达成提示`, `${field.title} goal criteria`)} aria-description={field.goal}>
            <Icon path={mdiHelpCircleOutline} size={0.8} aria-hidden />
          </span>
        </Tooltip>
      </Group>
    </Table.Td>
  </>
}

export default function ProjectAnalysis({ project, meta, actions, editable, refreshId, onLock, onSaved }: Props) {
  const projectId = project.id
  const text = useBilingualText()
  const labels = useAnalysisLabels()
  const [record, setRecord] = useState<AnalysisRecord>()
  const [draft, setDraft] = useState<AnalysisDraft>()
  const [loadedId, setLoadedId] = useState<number>()
  const [archiving, setArchiving] = useState(false)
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
  const toolbar = <WorkspaceToolbar actions={actions}>
    <Title order={2} fz="var(--app-section-title-size)">C631S</Title>
    {record?.closed ? <Text size="sm" c="dimmed">{text('项目已完结，仅支持查看', 'Project closed · Read only')}</Text> :
      record?.updatedAt && <Text size="sm" c="dimmed">{text('最近更新', 'Last updated')} · {record.updatedByName}　{formatDateTime(record.updatedAt)}</Text>}
  </WorkspaceToolbar>
  if (!record) return <>{toolbar}{retry ?? <WorkspacePending />}</>
  const canEdit = editable && record.canEdit && !record.closed && !readError
  const items = draft ?? record.items
  const summary = analysisSummary(items)
  const titles = [text('要素分析', 'Key factors'), text('趋赢力判断', 'Competitive position'), text('策略制定及下一步计划', 'Strategy and next steps')]
  const codes = { C: 'C', 6: '6', 3: '3(F)', 1: '1(W)', S: 'S' }

  function cancel() {
    confirmLeave(() => {
      if (conflict) setLoadedId(undefined)
      clearFeedback()
      setDraft(undefined)
    })
  }
  function submit(archive: boolean) {
    if (!record || !canEdit || reading || busy || conflict || (archive ? !summary.entered : !dirty)) return
    void run(async () => {
      setArchiving(archive)
      try {
        const next = await saveAnalysis(record, items, meta.requestToken, archive)
        setRecord(next)
        setDraft(undefined)
        if (next.event) onSaved(next.event)
        notifications.show({ color: 'teal', message: archive ? text('项目分析已保存并存档', 'Analysis saved and archived') : text('项目分析已保存', 'Analysis saved') })
      } finally { setArchiving(false) }
    })
  }

  return <Stack gap="md" className={css.analysis} aria-busy={busy || reading}>
    {toolbar}
    {retry}
    <Group justify="space-between" gap="xs">
      <div className={css.totals}>
        <span>{text('已录入', 'Entered')} <b>{summary.entered}</b> / {summary.total}</span>
        <span>{text('已达成', 'Achieved')} <b>{summary.achieved}</b> / {summary.total}</span>
      </div>
      <AnalysisScore goals={summary.goals} />
    </Group>
    <AnalysisOverview project={project} meta={meta} goals={summary.goals} />
    <Stack gap="lg" inert={busy || reading || undefined}>
      {analysisSections.map((groups, index) => <section key={titles[index]} className={css.section}>
        <Title order={3} fz="md" className={css.sectionTitle}>{index + 1}、{titles[index]}</Title>
        <div className={table.regular}>
          <BusinessTable aria-label={titles[index]} className={css.matrix} layout="fixed" horizontalSpacing="sm" stickyHeader>
            <Table.Thead><Table.Tr>
              <Table.Th scope="col" w="7rem" ta="center">{text('分析维度', 'Dimension')}</Table.Th>
              <Table.Th scope="col" w={index === 2 ? '40%' : '36%'}>{text('分析要素', 'Factor')}</Table.Th>
              <Table.Th scope="col">{text('信息录入', 'Details')}</Table.Th>
              <Table.Th scope="col" w="8rem" ta="center">{text('目标是否达成', 'Goal achieved')}</Table.Th>
            </Table.Tr></Table.Thead>
            {groups.map(({ code, keys }) => <Table.Tbody key={code}>
              {keys.map((key, position) => {
                const saved = record.items[key]
                return <Table.Tr key={key}>
                  {position === 0 && <Table.Th scope="rowgroup" rowSpan={keys.length} className={css.dimension}>
                    <strong>{codes[code]}</strong>{labels.groups[code]}
                  </Table.Th>}
                  <AnalysisField field={labels.fields[key]} answer={items[key] ?? analysisAnswer('', false)} rows={key === 'nextPlan' ? 3 : 2}
                    stamp={saved?.updatedAt ? `${saved.updatedByName} · ${formatDateTime(saved.updatedAt)}` : undefined}
                    change={canEdit ? next => setDraft(previous => ({ ...(previous ?? analysisDraft(record.items)), [key]: next })) : undefined} />
                </Table.Tr>
              })}
            </Table.Tbody>)}
          </BusinessTable>
        </div>
      </section>)}
    </Stack>
    <AnalysisHistory key={`${record.version}:${refreshId}`} projectId={projectId} meta={meta} version={record.version}
      refreshId={refreshId} feedback={feedback} busy={busy || reading} actions={archiveReady => canEdit && <Group gap="sm" ms="auto">
        {dirty && <Badge color="orange">{text('未保存', 'Unsaved')}</Badge>}
        <FormActions cancelLabel={text('取消修改', 'Discard edits')} onCancel={cancel} cancelDisabled={busy || reading || (!dirty && !conflict)}
          submitLabel={text('保存分析', 'Save analysis')} onSubmitClick={() => submit(false)} saving={busy && !archiving && !conflict}
          submitDisabled={busy || !dirty || conflict || reading}
          secondaryAction={<Tooltip label={text('保存本次分析，并生成一份只读快照。', 'Save this analysis and create a read-only snapshot.')}>
            <Button type="button" variant="light" leftSection={<Icon path={mdiArchiveOutline} size={0.78} aria-hidden />}
              disabled={busy || reading || conflict || !summary.entered || (!archiveReady && !dirty)} loading={archiving}
              onClick={() => submit(true)}>{text('存档当前数据', 'Save and archive')}</Button>
          </Tooltip>} />
      </Group>} />
  </Stack>
}
