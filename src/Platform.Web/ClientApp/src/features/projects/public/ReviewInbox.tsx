import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import useSWR from 'swr'
import { Alert, Badge, Button, Center, Group, Loader, SegmentedControl, Stack, Table, Text } from '@mantine/core'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { BusinessTable, RecordDialog, TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { readPhase } from '@Shared/utils/readPhase'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { type ApprovalRow, type ProjectMetadata, loadProjectsData, projectsBaseUrl, projectsPageSize } from '../api/projectApi'
import { type PagedResponse } from '@Shared/api/moduleApi'
import { formatDateTime } from '@Shared/utils/businessDate'
import { formatMoney } from '@Shared/utils/currency'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { resolveUserName } from '../model/projectLabels'

export default function ReviewInbox({ meta }: { meta: ProjectMetadata }) {
  const text = useBilingualText()
  const scope = useRef<HTMLDivElement>(null)
  const [selection, setSelection] = useState<{ key: string; trigger: HTMLButtonElement }>()
  const [params, setParams] = useSearchParams()
  const handled = params.get('handled') === 'true'
  const requested = Number(params.get('page'))
  const page = Number.isInteger(requested) && requested > 0 && requested <= 100000 ? requested : 1
  const changeScope = useCallback((nextHandled: boolean, nextPage: number) => {
    const next = new URLSearchParams(params)
    if (nextHandled) next.set('handled', 'true')
    else next.delete('handled')
    if (nextPage > 1) next.set('page', String(nextPage))
    else next.delete('page')
    setParams(next, { replace: true })
    scope.current?.scrollIntoView({ block: 'nearest' })
  }, [params, setParams])

  const allowed = meta.canApprove || meta.isAdmin
  const url = `${projectsBaseUrl}/approvals?handled=${handled}&page=${page}`
  const { data, error, isValidating, mutate } = useSWR(
    allowed ? [url, meta.userId] : null,
    ([path]) => loadProjectsData<PagedResponse<ApprovalRow>>(path),
    { keepPreviousData: false, revalidateOnMount: true, dedupingInterval: 0, shouldRetryOnError: false }
  )
  const denied = !allowed || isResourceUnavailable(error)
  const lastPage = Math.max(1, Math.ceil((data?.total ?? 0) / projectsPageSize))
  const outside = Boolean(data && page > lastPage)
  // Only a confirmed total for this exact query can move us off the requested page.
  useEffect(() => {
    if (outside && !denied && !isValidating && !error) changeScope(handled, lastPage)
  }, [changeScope, denied, error, handled, isValidating, lastPage, outside])

  const missingSlice = data && !outside && data.total > 0 && !data.items.length
  const result = denied || outside || missingSlice ? undefined : data
  const phase = readPhase({
    hasData: !!result,
    empty: result?.total === 0,
    error: error || missingSlice,
    validating: isValidating,
  })
  const refresh = () => void mutate()
  const pendingLabel = text('待我审批', 'Awaiting my review')
  const handledLabel = text('我已处理', 'Reviewed by me')
  const detailTitle = text('审批详情', 'Review details')
  const action = handled ? text('查看', 'View') : text('去审批', 'Review')
  const amount = text('含税金额', 'Total incl. tax')
  const submission = text('提交人 / 提交时间', 'Submitter / time')
  const level = text('我的环节', 'My step')
  const decision = text('我的决定', 'My decision')
  const overall = text('整单状态', 'Quote status')
  const statuses = {
    pending: [text('审批中', 'In review'), 'blue'],
    approved: [text('已通过', 'Approved'), 'teal'],
    rejected: [text('已驳回', 'Rejected'), 'red'],
    draft: [text('草稿', 'Draft'), 'gray'],
  }
  const rows = result?.items.map(({ id, name, code, quote }) => {
    const mine = quote.steps.findIndex((step) => step.userId === meta.userId)
    const step = quote.steps[mine]
    const current = quote.steps.findIndex((item) => item.status === 'pending' || item.status === 'rejected')
    const [status, color] = statuses[quote.status]
    const fields = [
      { label: amount, value: <Text size="sm" fw={600} style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(quote.total)}</Text> },
      { label: submission, value: <div>
        {resolveUserName(meta.users, quote.submittedBy)}
        <Text size="xs" c="dimmed" mt={4}>{formatDateTime(quote.submittedAt)}</Text>
      </div> },
      { label: level, value: step ? <div>
        {step.label}
        <Text size="xs" c="dimmed" mt={4}>{text(`第 ${mine + 1} 级`, `Step ${mine + 1}`)}</Text>
      </div> : '—' },
      { label: decision, value: <div>
        {step?.status === 'approved' ? (
          <Badge variant="light" color="teal">{text('我已通过', 'I approved')}</Badge>
        ) : step?.status === 'rejected' ? (
          <Badge variant="light" color="red">{text('我已驳回', 'I rejected')}</Badge>
        ) : step?.status === 'pending' ? <Badge variant="light" color="orange">{pendingLabel}</Badge> : '—'}
        {handled && <Text size="xs" c="dimmed" mt={4}>{formatDateTime(step?.decidedAt)}</Text>}
      </div> },
      { label: overall, value: <div>
        <Badge color={color}>{status}</Badge>
        {current >= 0 && <Text size="xs" c="dimmed" mt={4}>
          {text(`第 ${current + 1} / ${quote.steps.length} 级`, `Step ${current + 1} of ${quote.steps.length}`)}
        </Text>}
      </div> },
    ]
    return { key: `${id}:${quote.revision}`, id, name, code, quote, round: `R${quote.revision}`, fields }
  })
  const selected = selection && rows?.find((row) => row.key === selection.key)
  if (selection && !selected) setSelection(undefined)
  const close = () => {
    setSelection(undefined)
    requestAnimationFrame(() => selection?.trigger.focus({ preventScroll: true }))
  }

  return (
    <Stack gap="md">
      <WorkspaceToolbar>
        <SegmentedControl
          ref={scope}
          aria-label={text('审批范围', 'Review queue')}
          h="var(--app-toolbar-field-size)"
          value={handled ? 'handled' : 'pending'}
          data={[{ value: 'pending', label: pendingLabel }, { value: 'handled', label: handledLabel }]}
          onChange={(value) => changeScope(value === 'handled', 1)}
        />
        <RefreshButton label={text('刷新报价审批', 'Refresh quote approvals')} loading={isValidating} onClick={refresh} />
      </WorkspaceToolbar>
      {denied ? (
        <Alert color="red">{text('当前账号无法查看报价审批。', 'This account cannot access quote approvals.')}</Alert>
      ) : (
        <Stack gap="md" role="region" aria-label={text('审批记录', 'Review records')} aria-busy={isValidating}>
          {(phase === 'failed' || phase === 'stale') && (
            <RetryNotice retryLabel={text('重试', 'Retry')} loading={isValidating} onRetry={refresh}>
              {text('报价审批读取失败，请重试。', 'Could not load quote approvals. Please try again.')}
            </RetryNotice>
          )}
          {phase === 'pending' && (
            <PendingRegion minHeight={180}>
              <Center h={180}><Loader size="sm" role="status" aria-label={text('正在读取审批记录', 'Loading reviews')} /></Center>
            </PendingRegion>
          )}
          {result && (result.total === 0 ? (
            <Empty
              appearance="panel"
              title={handled ? text('暂无已处理的报价', 'No reviews yet') : text('暂无待我审批的报价', 'No quotes awaiting your review')}
              description={handled
                ? text('通过或驳回的报价将按轮次显示在这里。', 'Each quote revision you approve or reject will appear here.')
                : text('报价流转到你负责的环节时会出现在这里。', 'Quotes will appear here when they reach your step.')}
            />
          ) : (
            <div className={table.wide}>
              <BusinessTable variant="clickable" layout="fixed" aria-label={handled ? handledLabel : pendingLabel}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th scope="col" w="28%">{text('项目 / 客户', 'Project / customer')}</Table.Th>
                    <Table.Th scope="col" w="14%">{amount}</Table.Th>
                    <Table.Th scope="col" w="16%">{submission}</Table.Th>
                    <Table.Th scope="col" w="12%">{level}</Table.Th>
                    <Table.Th scope="col" w="14%">{decision}</Table.Th>
                    <Table.Th scope="col">{overall}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {rows?.map(({ key, name, code, quote, round, fields }) => (
                    <Table.Tr key={key}>
                      <Table.Td className={`${table.primary} ${table.full}`}>
                        <Group gap="xs" wrap="nowrap" align="flex-start">
                          <Badge color="gray" variant="light" flex="none">{round}</Badge>
                          <TableTrigger aria-label={`${detailTitle} ${name} ${round}`}
                            onClick={(event) => setSelection({ key, trigger: event.currentTarget })}>
                            <Text span inherit lineClamp={2}>{name}</Text>
                          </TableTrigger>
                        </Group>
                        <Text size="xs" c="dimmed" mt={4} lineClamp={2}>{code} · {quote.customerName}</Text>
                      </Table.Td>
                      {fields.map(({ label, value }, index) => (
                        <Table.Td key={label} data-label={label} className={index === fields.length - 1 ? table.full : undefined}>
                          {value}
                        </Table.Td>
                      ))}
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </BusinessTable>
            </div>
          ))}
          {selected && <RecordDialog title={detailTitle} onClose={close} fields={[
            { label: text('项目名称', 'Project name'), value: selected.name },
            { label: text('项目编号', 'Project code'), value: selected.code },
            { label: text('客户', 'Customer'), value: selected.quote.customerName },
            { label: text('报价轮次', 'Revision'), value: selected.round },
            ...selected.fields,
          ]} actions={
            <Button component={Link} aria-label={`${action} ${selected.name} ${selected.round}`}
              state={{ reviewPage: page, handled }} to={`/projects/${selected.id}?view=quote&revision=${selected.quote.revision}&from=approvals`}>
              {action}
            </Button>
          } />}
          {phase !== 'failed' && (
            <ListFooter pending={!result} total={result?.total ?? 0} page={page} pageSize={projectsPageSize}
              onPageChange={(next) => changeScope(handled, next)}>
              {result && (handled
                ? text(`共 ${result.total} 条已处理记录`, `Reviewed: ${result.total}`)
                : text(`共 ${result.total} 条待审批记录`, `Pending: ${result.total}`))}
            </ListFooter>
          )}
        </Stack>
      )}
    </Stack>
  )
}
