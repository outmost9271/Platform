import { Alert, Badge, Button, Group, Stack, Text, Textarea, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiChartBoxOutline, mdiClipboardCheckOutline } from '@mdi/js'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSWRConfig } from 'swr'
import { getApiErrorMessage, isConflictError, isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { formatDateTime, getBusinessToday, toBusinessDate } from '@Shared/utils/businessDate'
import { boardUrl, closePlan, entriesUrl, planUrl, reviewUrl } from '../api/marketingPlansApi'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { deadline } from '../model/planStatus'
import { entryFromPlan, needsInput, type Plan, type PlanListResponse, type PlanResponse } from '../model/plans'
import { changeDecision, newReview, reconcile, reviewStatus, type Decision, type Review, type ReviewInput, type ReviewResponse, type ReviewTab } from '../model/review'
import { dimensions, PlanPanels, usePlanGroups } from './PlanGroup'
import { ReviewOverview } from './ReviewOverview'
import { ReviewWork } from './ReviewWork'
import classes from '../Plans.module.css'

type Props = { plan: Plan; userId: string; back: ReactNode; exit: () => void }

// Each visit starts with an authenticated read. Avoid replacing an open review when a tab regains focus.
export function PlanReview(props: Props) {
  const [state, setState] = useState<ReviewResponse>()
  const [error, setError] = useState<unknown>()
  const [attempt, setAttempt] = useState(0)
  const url = reviewUrl(props.plan.id)
  useEffect(() => {
    let active = true
    loadModule<ReviewResponse>(url).then((result) => {
      if (active) setState(result)
    }).catch((reason) => { if (active) setError(reason) })
    return () => { active = false }
  }, [url, attempt])
  if (state) return <ReviewForm {...props} initial={state} />
  return <Stack><Group>{props.back}</Group>{error ? <ReadError error={error} retry={() => {
    setError(undefined)
    setAttempt(attempt + 1)
  }} /> : <WorkspacePending />}</Stack>
}

function storedInput(key: string, review: Review) {
  if (review.closedAt) return
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) ?? 'null') as ReviewInput | null
    if (stored && [stored.summary, stored.reason, stored.improvement, stored.note].every((value) => typeof value === 'string')) return stored
  } catch { /* Private browsing can restrict storage. */ }
}

function ReviewForm({ userId, back, exit, initial }: Props & { initial: ReviewResponse }) {
  const text = useBilingualText()
  const labels = usePlanLabels()
  const groups = usePlanGroups()
  const { mutate } = useSWRConfig()
  const [state, setState] = useState(initial)
  const { review } = state
  const { evidence, closedAt } = review
  const { plan } = evidence
  const period = labels.periodLabel(plan)
  const key = `marketing-review:${userId}:${plan.id}`
  const [saved, setSaved] = useState(() => storedInput(key, review))
  const [draft, setDraft] = useState(() => saved ? reconcile(review, saved) : newReview(review))
  const [active, select] = useState<ReviewTab>('overview')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [denied, setDenied] = useState<unknown>()
  const [stale, setStale] = useState(false)
  const [validate, setValidate] = useState(false)
  const [changed, setChanged] = useState(saved !== undefined && saved.evidenceKey !== review.evidenceKey)
  const locked = useRef(false)
  const workspace = useRef<HTMLDivElement>(null)
  const readOnly = !!closedAt
  const preview = !readOnly && plan.end >= getBusinessToday()
  const overdue = (closedAt ? toBusinessDate(closedAt) : getBusinessToday()) > deadline(plan)
  const dirty = !denied && !readOnly && JSON.stringify(saved ?? newReview(review)) !== JSON.stringify(draft)
  const { confirmLeave } = useWorkspaceGuard(dirty, busy)
  const status = reviewStatus(evidence, draft)
  const { pending, missingField, missed, improve } = status
  const first = pending[0]
  const unfilled = needsInput(plan)
  const title = readOnly ? text('完结记录', 'Archive') : preview ? text('完结预览', 'Preview')
    : unfilled ? text('未填报完结', 'Close unfilled') : text('完结复盘', 'Review')
  const changedHint = text('数据已更新，已保留总结文字，请重新核对工作项。', 'Evidence changed. Summary text was retained. Review the work items again.')

  function stash() {
    try {
      sessionStorage.setItem(key, JSON.stringify(draft))
      setSaved(draft)
      notifications.show({ color: 'teal', message: text('复盘已暂存，关闭此标签页后失效。', 'Saved for this tab session.') })
    } catch { notifications.show({ color: 'red', message: text('无法暂存，请勿关闭页面。', 'Cannot save. Keep this page open.') }) }
  }
  function archived(result: Review) {
    const next = { ...result.evidence.plan, closedAt: result.closedAt }
    try { sessionStorage.removeItem(key) } catch { /* The closed record always takes precedence. */ }
    setState({ review: result, requestToken: state.requestToken, live: null })
    setDraft(newReview(result))
    select('overview')
    setSaved(undefined)
    setStale(false)
    setChanged(false)
    void mutate<PlanResponse>([planUrl(plan), userId], { plan: next, parentAmount: result.evidence.parentAmount, requestToken: state.requestToken }, { revalidate: false })
    void mutate<PlanListResponse>([entriesUrl, userId], (list) => list && ({
      ...list, items: list.items.map((entry) => entry.id === next.id ? entryFromPlan(next) : entry),
    }), { revalidate: false })
    void mutate((cacheKey) => Array.isArray(cacheKey) && String(cacheKey[0]).startsWith(`${boardUrl}/overview`))
  }
  async function request(close: boolean) {
    if (locked.current || (close && (readOnly || preview || stale || first || missingField))) return
    setConfirm(false)
    locked.current = true
    setBusy(true)
    setError('')
    try {
      if (close) {
        archived(await closePlan(plan.id, draft, state.requestToken))
        notifications.show({ message: text('计划已完结，复盘结果已归档。', 'Plan closed and archived.'), color: 'teal' })
      } else {
        const latest = await loadModule<ReviewResponse>(reviewUrl(plan.id))
        if (latest.review.closedAt) archived(latest.review)
        else {
          setChanged(draft.evidenceKey !== latest.review.evidenceKey)
          setDraft(reconcile(latest.review, draft))
          setStale(false)
        }
        setState(latest)
        select('overview')
      }
    } catch (reason) {
      if (isResourceUnavailable(reason)) setDenied(reason)
      else {
        if (close) setStale(true)
        setError(isConflictError(reason) ? text('计划或业务记录已变化，请刷新核对后再提交。', 'Records changed. Refresh and check before submitting again.')
          : getApiErrorMessage(reason, close ? text('提交结果未确认，请先刷新核对。', 'Result unknown. Refresh to check.') : text('读取失败，请重试。', 'Could not refresh. Retry.')))
      }
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  function go(item?: Decision) {
    select(item?.kind ?? 'summary')
    requestAnimationFrame(() => {
      const target = item ? `[data-review-row="${item.index}"]` : 'textarea[aria-invalid="true"]'
      const el = workspace.current?.querySelector<HTMLElement>(target)
      el?.focus({ preventScroll: true })
      el?.scrollIntoView({ block: 'nearest' })
    })
  }
  function next() {
    if (first) go(first)
    else if (active !== 'summary' || missingField) {
      setValidate(active === 'summary')
      go()
    } else setConfirm(true)
  }
  const tabs: { key: ReviewTab; label: string; summary: string; icon: string }[] = [
    { key: 'overview', label: text('目标达成', 'Targets'), summary: '', icon: mdiChartBoxOutline },
    ...dimensions.flatMap((kind) => {
      const total = draft.decisions.filter((row) => row.kind === kind).length
      const done = total - pending.filter((row) => row.kind === kind).length
      return total ? [{ key: kind, ...groups[kind], summary: `${done} / ${total}` }] : []
    }),
    { key: 'summary', label: text('完结总结', 'Summary'), summary: missingField ? '' : '✓', icon: mdiClipboardCheckOutline },
  ]
  const fields = [
    { field: 'summary', label: text('本期工作总结', 'Summary'), required: true, hint: text('本期主要成果、过程和经验', 'Results, process and lessons') },
    { field: 'reason', label: unfilled ? text('未填报原因', 'Missing submission') : text('目标未达成原因', 'Reason for shortfall'), required: missed, hint: text('说明偏差及影响因素', 'Explain the gap') },
    { field: 'improvement', label: text('下期改进措施', 'Next steps'), required: improve, hint: text('下期准备采取哪些行动？', 'What will you do next?') },
    { field: 'note', label: text('补充说明', 'Notes'), required: false, hint: text('其他需要保留的信息', 'Additional information') },
  ] as const
  if (denied) return <Stack><Group>{back}</Group><ReadError error={denied} retry={exit} /></Stack>
  return <Stack gap="md" ref={workspace} miw={0} aria-busy={busy}>
    <WorkspaceToolbar actions={readOnly ? <Button variant="default" onClick={exit}>{text('查看计划', 'View plan')}</Button>
      : <FormActions className={classes.actions} gap="sm" saving={busy} cancelDisabled={busy} onCancel={() => confirmLeave(exit)}
        cancelLabel={text('返回计划', 'Back to plan')} submitDisabled={stale || (preview && !first && active === 'summary')}
        secondaryAction={<Button type="button" disabled={busy || !dirty} variant="light" onClick={stash}>{text('暂存复盘', 'Save in tab')}</Button>}
        onSubmitClick={next} submitLabel={first ? text(`前往核对（${pending.length}）`, `Review ${pending.length} items`)
          : active !== 'summary' ? text('填写总结', 'Write summary') : preview ? text('周期结束后可完结', 'Available after period') : text('确认完结', 'Close plan')} />}>
      {back}<Title order={2} fz="var(--app-section-title-size)">{labels.names[plan.kind]} · {title}</Title>
      <Text c="dimmed" size="sm">{period}</Text>
      <Badge variant="light" color={readOnly ? 'teal' : overdue ? 'red' : 'orange'}>{readOnly ? text('已完结', 'Closed')
        : preview ? text('预览', 'Preview') : overdue ? text('逾期未完结', 'Overdue') : text('待完结', 'Due')}</Badge>
      {plan.lateEntry && <Badge color="orange" variant="light">{text('期后补建', 'Added late')}</Badge>}
      <RefreshButton label={text('刷新核对依据', 'Refresh evidence')} onClick={() => void request(false)} loading={busy} />
    </WorkspaceToolbar>
    <Group gap="sm" c="dimmed" fz="sm">
      {readOnly ? <span>{text('完结人', 'Closed by')}：{review.userName}　{formatDateTime(closedAt)}{overdue && text(' · 逾期完结', ' · Late')}</span>
        : <span>{preview ? text('本期结束后才能正式完结。', 'Close after the period ends. ') : ''}{text('完结期限', 'Due')}：{deadline(plan)}</span>}
      <span>·</span><span>{readOnly ? text('以下为完结时的记录，业务变化不会改写归档。', 'Archived values do not change.')
        : text('未达标也可完结，请核对异常并说明后续安排。', 'You can close below target. Explain exceptions and next steps.')}</span>
      {saved && !readOnly && <span>· {dirty ? text('有未暂存的修改', 'Unsaved changes') : text('本标签页已暂存', 'Draft in this tab')}</span>}
    </Group>
    {error && <Alert color="red" role="alert">{error} <Button size="compact-sm" variant="light" disabled={busy} onClick={() => void request(false)}>{text('刷新核对', 'Refresh')}</Button></Alert>}
    {changed && <Alert color="orange">{changedHint}</Alert>}
    <div inert={busy || undefined}>
      <PlanPanels title={text('复盘内容', 'Review')} active={active} onSelect={select} caption={text('已核对', 'Checked')} items={tabs}>
        {active === 'overview' ? <ReviewOverview data={evidence} input={draft} status={status} live={state.live} />
          : active === 'summary' ? <Stack gap="sm">
            <Text fw={600}>{text('完结总结', 'Summary')}</Text>
            {!!first && <Alert color="orange">{text(`还有 ${pending.length} 项需要核对。`, `${pending.length} items still to check.`)}
              <Button variant="subtle" size="compact-sm" onClick={() => go(first)}>{text('前往核对', 'Review now')}</Button></Alert>}
            {fields.map(({ field, label, required, hint }) => readOnly ? draft[field] && <Stack gap={4} key={field}>
              <Text size="sm" c="dimmed">{label}</Text><Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{draft[field]}</Text>
            </Stack> : <Textarea key={field} label={label} required={required} autosize minRows={field === 'summary' ? 3 : 2} maxRows={8}
              maxLength={2000} placeholder={hint} value={draft[field]} error={validate && required && !draft[field].trim() && text('请填写此项', 'Required')}
              onChange={(event) => setDraft({ ...draft, [field]: event.currentTarget.value })} />)}
          </Stack> : <ReviewWork kind={active} data={evidence} draft={draft} readOnly={readOnly} change={(row) => setDraft(changeDecision(evidence, draft, row))} />}
      </PlanPanels>
    </div>
    {confirm && <DraggableModal opened appearance="compact" title={text('确认完结这份计划？', 'Close this plan?')} size="md" onClose={() => setConfirm(false)}>
      <Stack><Text size="sm" fw={600}>{labels.names[plan.kind]} · {period}</Text>
        {!!evidence.children.filter((item) => !item.closedAt).length && <Text size="sm" c="orange">
          {text(`还有 ${evidence.children.filter((item) => !item.closedAt).length} 份下级计划需要单独完结。`, 'Some subperiods still need their own review.')}
        </Text>}
        <Text size="sm">{text('完结后计划及复盘将只读，不能再修改。此操作不会完结关联项目或其他周期计划。', 'The plan and review will be read-only. Other periods and projects stay unchanged.')}</Text>
        <FormActions onCancel={() => setConfirm(false)} cancelLabel={text('再核对一下', 'Go back')} submitLabel={text('完结并归档', 'Close and archive')} onSubmitClick={() => void request(true)} />
      </Stack>
    </DraggableModal>}
  </Stack>
}
