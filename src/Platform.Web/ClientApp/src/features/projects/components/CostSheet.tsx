import { Alert, Badge, Button, FileInput, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiDownloadOutline, mdiPencilOutline, mdiUploadOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { writeProjects, type PriceSheet, type ProjectDetail } from '../api/projectApi'
import { useProjectMutation } from '../hooks/useProjectMutation'
import { draftFromSheet, sameDraft, validateSheet, type BidDraft } from '../model/bidDraft'
import { costSheetCsv, parseCostSheetCsv } from '../model/costSheetCsv'
import { PriceSheetBody } from './BidSheet'
import type { DetailActions } from './ProjectJourney'
import styles from './BidDesk.module.css'

function download(sheet: Pick<PriceSheet, 'lines' | 'note'>, name: string) {
  const url = URL.createObjectURL(new Blob([costSheetCsv(sheet)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${name}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function ImportCosts({ close, replace }: { close: () => void; replace: (draft: BidDraft) => void }) {
  const text = useBilingualText()
  const [file, setFile] = useState<File | null>(null)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  async function load() {
    if (!file || reading) return
    if (!file.name.toLowerCase().endsWith('.csv') || file.size > 1024 * 1024) {
      setError(text('请选择不超过 1 MB 的 CSV 文件。', 'Choose a CSV file up to 1 MB.'))
      return
    }
    setReading(true)
    try {
      replace(parseCostSheetCsv(await file.text(), text))
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof DOMException) ? reason.message :
        text('无法读取文件，请重新选择。', 'Could not read the file. Choose another file.'))
    } finally {
      setReading(false)
    }
  }
  return <DraggableModal opened size="md" title={text('导入成本单', 'Import cost sheet')} busy={reading}
    onClose={() => { if (!reading) close() }}>
    <Stack gap="md">
      <FileInput label={text('成本单文件', 'Cost sheet file')} accept=".csv" required disabled={reading} value={file}
        placeholder={text('选择 UTF-8 编码的 CSV 文件（最多 1 MB）', 'Choose a UTF-8 CSV file (up to 1 MB)')}
        error={error || undefined} onChange={value => { setFile(value); setError('') }} />
      <Stack gap={4}>
        <Text size="sm">{text('按模板填写，成本说明只填在第一条明细中。', 'Use the template and enter sheet notes on the first item only.')}</Text>
        <Button variant="subtle" w="fit-content" onClick={() => download({ lines: [], note: '' }, '成本单模板')}>
          {text('下载导入模板', 'Download template')}
        </Button>
      </Stack>
      <Alert color="orange">{text('导入会替换编辑区的全部明细和成本说明，包括未保存的修改。核对后点击「保存成本单」才会更新项目。',
        'Import replaces all items and notes, including unsaved edits. Review and save the cost sheet to update the project.')}</Alert>
      <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={close} cancelDisabled={reading}
        submitLabel={text('确认覆盖', 'Replace all')} submitColor="orange" submitDisabled={!file} saving={reading} onSubmitClick={load} />
    </Stack>
  </DraggableModal>
}

export default function CostSheet({ project, meta, editable, onChange, onLock }: DetailActions & { editable: boolean }) {
  const text = useBilingualText()
  const sheet = project.content.costSheet
  const [original] = useState(() => draftFromSheet(sheet))
  const [draft, setDraft] = useState<BidDraft>()
  const [attempted, setAttempted] = useState(false)
  const [importing, setImporting] = useState(false)
  const paper = useRef<HTMLDivElement>(null)
  const { busy, conflict, feedback, clearFeedback, run } = useProjectMutation(project, onChange)
  const dirty = !!draft && !sameDraft(original, draft)
  const { confirmLeave } = useWorkspaceGuard(dirty || conflict, busy || importing)
  const locked = dirty || busy || conflict || importing
  useLayoutEffect(() => { onLock(locked); return () => onLock(false) }, [locked, onLock])
  const report = draft && validateSheet(draft, text, 'cost')
  const exportable = report ? report.input : sheet
  function cancel() {
    confirmLeave(() => {
      clearFeedback()
      setDraft(undefined)
      setAttempted(false)
    })
  }
  function save() {
    if (!editable || !dirty || conflict) return
    const input = report?.input
    if (!input) {
      setAttempted(true)
      requestAnimationFrame(() => paper.current?.querySelector<HTMLElement>('[data-bid-invalid]')?.focus())
      return
    }
    void run(async () => {
      const next = await writeProjects<ProjectDetail>(`/${project.id}/cost-sheet`,
        { version: project.version, ...input }, meta.requestToken, 'put')
      if (next.id !== project.id || !Number.isSafeInteger(next.version) || next.version <= project.version ||
        !Array.isArray(next.content?.costSheet?.lines)) throw new Error('Invalid cost sheet response')
      onChange(next)
      notifications.show({ color: 'teal', message: text('成本单已保存', 'Cost sheet saved') })
    })
  }
  return <Stack gap="md" className={`${styles.desk} ${styles.paper}`} ref={paper} aria-busy={busy} inert={busy || undefined}>
    <WorkspaceToolbar actions={<>
      {editable && <Button variant="default" h="var(--app-toolbar-field-size)" disabled={conflict} aria-haspopup="dialog"
        leftSection={<Icon path={mdiUploadOutline} size={0.85} aria-hidden />} onClick={() => setImporting(true)}>
        {text('导入成本单', 'Import cost sheet')}
      </Button>}
      <Button variant="default" h="var(--app-toolbar-field-size)" disabled={!exportable}
        leftSection={<Icon path={mdiDownloadOutline} size={0.85} aria-hidden />}
        onClick={() => { if (exportable) download(exportable, `${project.code}-成本单`) }}>
        {text('导出成本单', 'Export cost sheet')}
      </Button>
      {editable && !draft && <Button h="var(--app-toolbar-field-size)" onClick={() => setDraft(original)}
        leftSection={<Icon path={mdiPencilOutline} size={0.85} aria-hidden />}>
        {sheet.lines.length || sheet.note ? text('编辑成本单', 'Edit cost sheet') : text('填写成本单', 'Fill in costs')}
      </Button>}
    </>}>
      <Title order={2} fz="var(--app-section-title-size)">{text('成本明细', 'Cost items')}</Title>
      {dirty ? <Badge color="orange">{text('未保存', 'Unsaved')}</Badge> :
        <Text size="sm" c="dimmed">{sheet.lines.length ? text(`共 ${sheet.lines.length} 项`, `${sheet.lines.length} items`)
          : text('至少保存一条明细才算完成', 'Save at least one item to complete the sheet.')}</Text>}
    </WorkspaceToolbar>
    <PriceSheetBody sheet={sheet} kind="cost" editor={draft && report ? { draft, report, attempted, change: setDraft } : undefined} />
    {feedback}
    {draft && <FormActions className={styles.commands} cancelLabel={text('取消', 'Cancel')} onCancel={cancel} cancelDisabled={busy} saving={busy}
      submitLabel={text('保存成本单', 'Save cost sheet')} onSubmitClick={save} submitDisabled={conflict || !dirty} />}
    {importing && <ImportCosts close={() => setImporting(false)} replace={next => {
      setDraft(next)
      setAttempted(false)
      clearFeedback()
      setImporting(false)
    }} />}
  </Stack>
}
