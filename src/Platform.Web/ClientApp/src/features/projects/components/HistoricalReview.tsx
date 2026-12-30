import { Alert, Badge, Box, Checkbox, Group, Stack, Table, Text, TextInput, getDefaultZIndex } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useEffect, useRef, useState } from 'react'
import { getApiErrorMessage, isConflictError, isHttpStatus, isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { WorkspacePending } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { FormActions } from '@Shared/ui/FormActions'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { formatMoney } from '@Shared/utils/currency'
import { loadProjectsData, projectsBaseUrl, projectsPageSize, writeProjects } from '../api/projectApi'
import {
  historicalDraft, historicalEdited, historicalQueueChanged, historicalSelection, type HistoricalDraft, type HistoricalReviewItem,
} from '../model/historicalReview'
import { useProjectResults } from '../model/projectLabels'
import { closedStage } from '../model/workflow'

const path = '/historical-review'
const lastPage = (total: number) => Math.max(1, Math.ceil(total / projectsPageSize))
type Selection = ReturnType<typeof historicalSelection>
type Page = { items: HistoricalReviewItem[]; total: number; page: number }
type Read = {
  page: number
  status: 'loading' | 'ready' | 'failed' | 'denied' | 'blocked'
  conflict?: HistoricalReviewItem[]
  unknown?: boolean
  confirmed?: string[]
}

// Read directly, not from a previous visit's cache. A shrinking queue may have lost its last page.
async function readPage(request: Read) {
  const fetchPage = (page: number) => loadProjectsData<Page>(`${projectsBaseUrl}${path}?page=${page}`)
  let data = await fetchPage(request.page)
  const page = Math.min(request.page, lastPage(data.total))
  if (page < request.page && data.page !== page) data = await fetchPage(page)
  const { items, total } = data
  if (data.page !== page || !Number.isSafeInteger(total) || total < 0 || !Array.isArray(items) ||
    (total > 0 && !items.length) || items.length > Math.min(total, projectsPageSize) ||
    new Set(items.map(item => item.projectId)).size !== items.length) throw new Error('Invalid historical review page')
  for (const { projectId, version, stage, quoteId } of items) {
    const applicable = stage === closedStage || (stage === 5 && quoteId !== null)
    if (!projectId || !Number.isSafeInteger(version) || !applicable || (quoteId !== null && !quoteId) ||
      request.confirmed?.includes(projectId)) throw new Error('Invalid historical project')
  }
  if (request.conflict && !historicalQueueChanged(request.conflict, items)) throw new Error('Stale historical review page')
  return data
}

function ReviewTable({ rows, today, edit, onPickerChange }: {
  rows: Selection['rows']; today: string; edit?: (row: HistoricalDraft) => void; onPickerChange?: (opened: boolean) => void
}) {
  const text = useBilingualText()
  const results = useProjectResults()
  const price = text('含税出货价（元）', 'Sale incl. tax (CNY)')
  const cost = text('成本（元）', 'Cost (CNY)')
  const date = text('业务完结日期', 'Closing date')
  const note = text('核价说明', 'Review notes')
  const title = edit ? text('待核对的历史项目', 'Historical projects to review') : text('本次确认项目', 'Selected projects')
  return <Box className={table.wide} mah={edit ? 'clamp(12rem, 100dvh - 21rem, 38rem)' : '40dvh'}
    role="region" aria-label={title} tabIndex={0} style={{ overflow: 'auto', scrollPaddingBlockStart: '4rem' }}>
    <BusinessTable layout="fixed" stickyHeader tabularNums horizontalSpacing="sm" aria-label={title}
      styles={{ td: { verticalAlign: 'top' } }}>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col" w={edit ? '25%' : undefined}>{text('项目 / 客户', 'Project / customer')}</Table.Th>
        {edit && <Table.Th scope="col">{note}</Table.Th>}
        <Table.Th scope="col" w="12rem">{price}</Table.Th>
        <Table.Th scope="col" w="12rem">{cost}</Table.Th>
        <Table.Th scope="col" w={edit ? '14rem' : '10rem'}>{date}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{rows.map(({ draft, invalid, profit, value }) => {
        const { item, selected } = draft
        const project = `${item.code} · ${item.name}`
        function money(field: 'total' | 'costTotal', label: string) {
          const amount = value[field]
          if (!edit) return amount === null ? '—' : formatMoney(amount)
          if (item.quoteId === null) return '—'
          return <TextInput required inputMode="decimal" aria-label={`${project} ${label}`} value={draft[field]}
            onChange={event => edit?.({ ...draft, [field]: event.currentTarget.value })}
            error={invalid[field] && (selected || draft[field] !== '') ? (field === 'total'
              ? text('须大于 0，至多一万亿元，最多两位小数', 'Enter 0.01–1 trillion, up to two decimals.')
              : text('须为 0 至一万亿元，最多两位小数', 'Enter 0–1 trillion, up to two decimals.')) : undefined} />
        }
        return <Table.Tr key={item.projectId} data-selected={selected || undefined}>
          <Table.Td className={table.full}>
            <Group gap="xs" wrap="nowrap" align="flex-start">
              {edit && <Checkbox aria-label={text(`勾选 ${project}`, `Select ${project}`)} checked={selected}
                onChange={event => edit({ ...draft, selected: event.currentTarget.checked })} />}
              <Box miw={0}>
                <Group gap="xs"><Badge color="gray">{results[item.result]}</Badge><Text size="xs" c="dimmed">{item.code}</Text></Group>
                <Text fw={600} size="sm">{item.name}</Text>
                <Text size="xs" c="dimmed">{item.customerName}</Text>
              </Box>
            </Group>
          </Table.Td>
          {edit && <Table.Td data-label={note} className={table.full} style={{ whiteSpace: 'pre-wrap' }}>
            {item.quoteId === null && <Text size="sm" fw={600}>{text('仅核对日期', 'Date only')}</Text>}
            {item.note}
          </Table.Td>}
          <Table.Td data-label={price}>{money('total', price)}</Table.Td>
          <Table.Td data-label={cost}>
            {money('costTotal', cost)}
            {profit && profit.amount < 0 && <Text size="xs" c="var(--mantine-color-error)" fw={600} mt={4}>
              {text('负毛利', 'Loss')} {formatMoney(profit.amount)}
            </Text>}
          </Table.Td>
          <Table.Td data-label={date} className={table.full}>
            {edit && item.stage === closedStage ? <>
              <WorkDatePickerInput inDialog required aria-label={`${project} ${date}`} minDate={item.createdDate} maxDate={today}
                value={draft.completedDate} onChange={completedDate => edit({ ...draft, completedDate })}
                popoverProps={{ onOpen: () => onPickerChange?.(true), onClose: () => onPickerChange?.(false) }}
                error={invalid.completedDate && (selected || draft.completedDate) ? text('请选择建档日至今天的日期', 'Choose a date from creation through today.') : undefined} />
              <Text size="xs" c="dimmed" mt={4}>{text('建档：', 'Created: ')}{item.createdDate}</Text>
            </> : value.completedDate ?? '—'}
          </Table.Td>
        </Table.Tr>
      })}</Table.Tbody>
    </BusinessTable>
  </Box>
}

function ConfirmReview({ selection, today, saving, cancel, submit }: {
  selection: Selection; today: string; saving: boolean; cancel: () => void; submit: () => void
}) {
  const text = useBilingualText()
  const [verified, setVerified] = useState(false)
  const quotes = selection.selected.filter(row => row.value.quoteId !== null).length
  const datesOnly = selection.selected.length - quotes
  return <DraggableModal opened appearance="compact" size="56rem" zIndex={getDefaultZIndex('modal') + 1}
    title={text('确认历史核价', 'Confirm historical review')} onClose={cancel} busy={saving}
    withCloseButton={!saving} closeOnEscape={!saving} closeOnClickOutside={false}>
    <Stack gap="md">
      <Alert color="orange">
        {quotes > 0 && <Text size="sm">{text(`你将批准 ${quotes} 张历史报价。系统会记录你本人的审核决定，赢单项目的含税出货价将按业务完结日期计入业绩。`,
          `You will approve ${quotes} historical quotes. The decision will be recorded in your name. Tax-inclusive sales on won projects count toward performance on the closing date.`)}</Text>}
        {datesOnly > 0 && <Text size="sm">{text(`${datesOnly} 个项目仅确认业务完结日期，不审批报价。`,
          `${datesOnly} projects require date confirmation only, not quote approval.`)}</Text>}
        {selection.rows.some(({ draft }) => !draft.selected && historicalEdited(draft)) && <Text size="sm" fw={600}>
          {text('未勾选的修改不会提交，确认成功后将随刷新丢弃。', 'Unselected edits will not be submitted and will be discarded on refresh.')}
        </Text>}
      </Alert>
      <ReviewTable rows={selection.selected} today={today} />
      <Checkbox checked={verified} onChange={event => setVerified(event.currentTarget.checked)}
        label={text('我已逐项核实，确认以上信息无误', 'I have personally verified each item above')} />
      <FormActions cancelLabel={text('返回核对', 'Go back')} onCancel={cancel} saving={saving} cancelDisabled={saving}
        submitLabel={quotes ? text('确认并批准报价', 'Confirm and approve quotes') : text('确认日期', 'Confirm dates')}
        submitDisabled={!verified || !selection.items} onSubmitClick={() => { if (verified) submit() }} />
    </Stack>
  </DraggableModal>
}

export function HistoricalReview({ token, onClose, refreshInbox }: {
  token: string; onClose: () => void; refreshInbox: () => void
}) {
  const text = useBilingualText()
  const today = getBusinessToday()
  const [read, setRead] = useState<Read>({ page: 1, status: 'loading' })
  const [sheet, setSheet] = useState<{ drafts: HistoricalDraft[]; total: number }>()
  const [failure, setFailure] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [picker, setPicker] = useState(false)
  const lock = useRef(false)
  const editor = useRef<HTMLDivElement>(null)
  const selection = historicalSelection(sheet?.drafts ?? [], today)
  const dirty = selection.selected.length > 0 || !!sheet?.drafts.some(historicalEdited)
  const { confirmLeave } = useWorkspaceGuard(dirty, saving || confirming)
  const loading = read.status === 'loading'
  const locked = read.status !== 'ready' || saving || confirming
  const close = () => confirmLeave(onClose)

  useEffect(() => {
    if (read.status !== 'loading') return
    let active = true
    readPage(read).then(data => {
      if (!active) return
      setSheet({ drafts: data.items.map(historicalDraft), total: data.total })
      setRead({ page: data.page, status: 'ready' })
    }, error => {
      if (!active) return
      if (isResourceUnavailable(error)) {
        setSheet(undefined)
        setRead({ page: read.page, status: 'denied' })
      } else setRead({ ...read, status: 'failed' })
    })
    return () => { active = false }
  }, [read])

  function changePage(page: number) {
    if (locked) return
    confirmLeave(() => {
      if (page !== read.page) setSheet(undefined)
      setFailure('')
      setRead({ page, status: 'loading' })
    })
  }

  function edit(row: HistoricalDraft) {
    if (!sheet || locked) return
    setFailure('')
    setSheet({ ...sheet, drafts: sheet.drafts.map(current => current.item.projectId === row.item.projectId ? row : current) })
  }

  function review() {
    if (locked || !selection.selected.length) return
    if (!selection.items) {
      setFailure(text('请先修正所选项目的金额或日期。', 'Correct the amounts or dates on selected projects first.'))
      requestAnimationFrame(() => {
        const field = editor.current?.querySelector<HTMLElement>('[data-selected] :is(input,button)[aria-invalid="true"], [data-selected] [data-error] :is(input,button)')
        field?.focus()
        field?.scrollIntoView({ block: 'center' })
      })
      return
    }
    // Only a new, explicit review can arm another submission, even after a failed request.
    lock.current = false
    setFailure('')
    setConfirming(true)
  }

  async function submit() {
    const { items } = selection
    if (!confirming || !sheet || !items || read.status !== 'ready' || lock.current) return
    lock.current = true
    setSaving(true)
    try {
      const result = await writeProjects<{ confirmed: number }>(`${path}/confirm`, { items }, token)
      if (result.confirmed !== items.length) throw new Error('Unconfirmed historical review result')
    } catch (error) {
      if (isResourceUnavailable(error)) {
        setSheet(undefined)
        setRead({ page: read.page, status: 'denied' })
      } else if (isConflictError(error)) {
        setRead({ page: read.page, status: 'blocked', conflict: selection.selected.map(row => row.draft.item) })
      } else if (isHttpStatus(error, 400) || isHttpStatus(error, 422)) {
        setFailure(getApiErrorMessage(error, text('未能确认，请核对输入后再试。', 'Not confirmed. Check your entries and try again.')))
      } else setRead({ page: read.page, status: 'blocked', unknown: true })
      return
    } finally {
      setSaving(false)
      setConfirming(false)
    }
    setSheet(undefined)
    setRead({ page: Math.min(read.page, lastPage(sheet.total - items.length)), status: 'loading', confirmed: items.map(item => item.projectId) })
    refreshInbox()
    notifications.show({ color: 'teal', message: text(`已确认 ${items.length} 个历史项目`, `Confirmed ${items.length} historical projects`) })
  }

  const recover = read.status === 'blocked' || read.status === 'failed'
  return <>
    <DraggableModal opened title={text('历史核价', 'Historical review')} size="76rem" onClose={close}
      closeOnClickOutside={false} closeOnEscape={!confirming && !picker} trapFocus={!confirming} attributes={{ content: { inert: confirming || undefined } }}>
      <Stack gap="sm" ref={editor}>
        {read.status === 'denied' ? <Alert color="red">{text('无法访问历史核价，请重新登录或核对管理员权限。', 'Sign in again or check administrator access.')}</Alert> : <>
          <Group wrap="nowrap" justify="space-between">
            <Text size="sm">{text('请核对 AI 助手准备的简易报价，已完结项目须核实业务完结日期。无报价时只核对日期。核实后可勾选本页一项或多项。',
              'Check the AI-prepared quotes and verify closing dates for closed projects. Without a quote, check only the date. Select one or more verified projects on this page.')}</Text>
            {!recover && <RefreshButton label={text('刷新历史核价', 'Refresh historical review')} loading={loading} onClick={() => changePage(read.page)} />}
          </Group>
          {recover && <RetryNotice retryLabel={text('刷新最新数据', 'Load latest data')} onRetry={() => {
            if (read.unknown) refreshInbox()
            setRead({ ...read, status: 'loading' })
          }}>
            {read.unknown ? text('提交结果不确定，请勿重复提交。刷新将替换本地输入，请重新核对待办。',
              'The outcome is unknown. Do not submit again. Refresh to replace local edits and check pending projects.')
              : read.conflict ? text('项目版本已过期，尚未取得新版本。刷新成功后将替换本地输入，请重新核对并勾选。',
                'Projects changed. Reload a newer version to replace your edits, then check and select again.')
                : text('无法读取最新的历史项目，请刷新。', 'Could not load current historical projects. Please refresh.')}
          </RetryNotice>}
          {failure && <Alert color="red" role="alert">{failure}</Alert>}
          {!sheet ? loading && <WorkspacePending /> : <Stack gap="sm" inert={locked || undefined} aria-busy={loading}>
            {sheet.total === 0 ? <Empty appearance="panel" title={text('暂无待核对的历史项目', 'No historical projects pending')} /> : <>
              <ReviewTable rows={selection.rows} today={today} edit={edit} onPickerChange={setPicker} />
              <ListFooter appearance="compact" total={sheet.total} page={read.page} pageSize={projectsPageSize} onPageChange={changePage}>
                {text(`共 ${sheet.total} 个待核对项目`, `${sheet.total} projects pending`)}
              </ListFooter>
            </>}
          </Stack>}
          <FormActions cancelLabel={text('关闭', 'Close')} onCancel={close} submitDisabled={locked || !selection.selected.length}
            submitLabel={text(`核对所选（${selection.selected.length}）`, `Review selected (${selection.selected.length})`)} onSubmitClick={review} />
        </>}
      </Stack>
    </DraggableModal>
    {confirming && <ConfirmReview selection={selection} today={today} saving={saving}
      cancel={() => { if (!lock.current) setConfirming(false) }} submit={submit} />}
  </>
}
