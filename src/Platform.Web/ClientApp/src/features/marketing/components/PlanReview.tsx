import { Alert, Button, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSWRConfig } from 'swr'
import { getApiErrorMessage, isConflictError, isHttpStatus, isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { Empty } from '@Shared/ui/Empty'
import { entriesUrl, planUrl, reviewUrl, saveReview } from '../api/marketingPlansApi'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { entryFromPlan, type Plan, type PlanListResponse, type PlanResponse } from '../model/plans'
import { changeDecision, checkDecision, hasChanges, newReview, reconcile, type ReviewKind, type ReviewResponse } from '../model/review'
import { dimensions, PlanPanels, usePlanGroups } from './PlanGroup'
import { ReviewWork } from './ReviewWork'

type Props = { plan: Plan; userId: string; back: ReactNode }

export function PlanReview(props: Props) {
  return <ReviewSession key={`${props.userId}/${props.plan.id}`} {...props} />
}

// Read once per visit. A background update of the parent plan must not replace unsaved input.
function ReviewSession({ plan, userId, back }: Props) {
  const text = useBilingualText()
  const { names, periodLabel } = usePlanLabels()
  const [initial, setInitial] = useState<ReviewResponse>()
  const [error, setError] = useState<unknown>()
  const [attempt, setAttempt] = useState(0)
  const url = plan.version ? reviewUrl(plan.id) : null
  useEffect(() => {
    if (!url) return
    let active = true
    loadModule<ReviewResponse>(url).then((result) => {
      if (active) setInitial(result)
    }).catch((reason) => { if (active) setError(reason) })
    return () => { active = false }
  }, [url, attempt])
  const heading = <>
    {back}<Title order={2} fz="var(--app-section-title-size)">{text('计划完成', 'Plan completion')}</Title>
    <Text size="sm" c="dimmed">{names[plan.kind]} · {periodLabel(plan)}</Text>
  </>
  function unavailable(reason: unknown) {
    setInitial(undefined)
    setError(reason)
  }
  if (url && initial?.review.evidence.plan.version) {
    return <ReviewForm initial={initial} userId={userId} heading={heading} unavailable={unavailable} />
  }
  return <Stack>
    <WorkspaceToolbar>{heading}</WorkspaceToolbar>
    {!url || initial ? <Empty appearance="panel" title={text('本期计划尚未制定，暂无可核对的工作。', 'This plan has not been prepared yet.')} />
      : error ? <ReadError error={error} retry={() => { setError(undefined); setAttempt(attempt + 1) }} /> : <WorkspacePending />}
  </Stack>
}

function ReviewForm({ initial, userId, heading, unavailable }: {
  initial: ReviewResponse; userId: string; heading: ReactNode; unavailable: (reason: unknown) => void
}) {
  const text = useBilingualText()
  const groups = usePlanGroups()
  const { mutate } = useSWRConfig()
  const [snapshot, setSnapshot] = useState(initial)
  const { evidence } = snapshot.review
  const { plan } = evidence
  const saved = useMemo(() => newReview(snapshot.review), [snapshot.review])
  const [draft, setDraft] = useState(saved)
  const [active, select] = useState<ReviewKind>(saved.decisions[0]?.kind ?? (plan.kind === 'week' ? 'opportunities' : 'projects'))
  const [validate, setValidate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [replacement, setReplacement] = useState<ReviewResponse>()
  const locked = useRef(false)
  const { confirmLeave } = useWorkspaceGuard(hasChanges(saved, draft), busy)
  const tabs = dimensions.filter((kind) => kind !== 'opportunities' || plan.kind === 'week').map((key) => {
    const rows = draft.decisions.filter((row) => row.kind === key)
    const done = rows.filter((row) => checkDecision(plan, row).completed).length
    return { key, ...groups[key], summary: rows.length ? `${done} / ${rows.length}` : text('未安排', 'None') }
  })

  function apply(next: ReviewResponse, input = newReview(next.review)) {
    setSnapshot(next)
    setDraft(input)
    setValidate(false)
    setStale(false)
    setReplacement(undefined)
    setError('')
    const updated = next.review.evidence.plan
    void mutate<PlanResponse>([planUrl(updated), userId], (current) => current && ({ ...current, plan: updated }), { revalidate: false })
    void mutate<PlanListResponse>([entriesUrl, userId], (list) => list && ({
      ...list, items: list.items.map((entry) => entry.id === updated.id ? entryFromPlan(updated) : entry),
    }), { revalidate: false })
  }

  async function request(operation: 'save' | 'refresh') {
    if (locked.current || (operation === 'save' && stale)) return
    locked.current = true
    setBusy(true)
    try {
      if (operation === 'save') {
        const review = await saveReview(plan.id, draft, snapshot.requestToken)
        apply({ review, requestToken: snapshot.requestToken })
        notifications.show({ color: 'teal', message: text('计划完成情况已保存', 'Plan completion saved') })
      } else {
        const latest = await loadModule<ReviewResponse>(reviewUrl(plan.id))
        const merged = reconcile(latest.review, saved, draft)
        if (merged) {
          apply(latest, merged)
          notifications.show({ message: text('已加载最新记录，请核对完成情况。', 'Latest records loaded. Check the work items.') })
        } else {
          setReplacement(latest)
          setError(text('部分修改无法合并。当前输入已保留，重新加载会放弃未保存的修改。',
            'Some changes conflict. Your input is still here. Reloading will discard unsaved edits.'))
        }
      }
    } catch (reason) {
      if (isResourceUnavailable(reason)) unavailable(reason)
      else if (operation === 'refresh') setError(text('无法读取最新记录，请重试。', 'Could not load the latest records. Try again.'))
      else if (isHttpStatus(reason, 400) || isHttpStatus(reason, 422)) {
        setError(getApiErrorMessage(reason, text('保存失败，请检查输入。', 'Could not save. Check your input.')))
      } else {
        setStale(true)
        setError(isConflictError(reason) ? text('计划或完成情况已变化，请刷新核对后再保存。', 'Records changed. Refresh and check before saving again.')
          : text('保存结果未确认，请先刷新核对。', 'Save not confirmed. Refresh to check the latest records.'))
      }
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current || stale) return
    const first = draft.decisions.find((row) => checkDecision(plan, row).missing)
    if (!first) return void request('save')
    setValidate(true)
    select(first.kind)
    const form = event.currentTarget
    requestAnimationFrame(() => {
      const field = form.querySelector<HTMLElement>('[aria-invalid="true"]:is(input, textarea)')
      field?.focus({ preventScroll: true })
      field?.scrollIntoView({ block: 'center' })
    })
  }

  return <form noValidate onSubmit={submit} aria-busy={busy}>
    <Stack miw={0}>
      <WorkspaceToolbar actions={<Button type="submit" h="var(--app-toolbar-field-size)" disabled={stale} loading={busy && !stale}>
        {text('保存', 'Save')}
      </Button>}>{heading}</WorkspaceToolbar>
      {error && <Alert color={stale ? 'orange' : 'red'} role="alert">
        {error}{stale && <Button type="button" size="compact-sm" variant="subtle" loading={busy}
          onClick={() => replacement ? confirmLeave(() => apply(replacement)) : void request('refresh')}>
          {replacement ? text('重新加载', 'Reload') : text('刷新核对', 'Refresh')}
        </Button>}
      </Alert>}
      <div inert={busy || undefined}>
        <PlanPanels title={text('工作类别', 'Work category')} active={active} onSelect={select} caption={text('已完成 / 计划', 'Done / Planned')} items={tabs}>
          <ReviewWork kind={active} data={evidence} draft={draft} validate={validate}
            change={(row) => setDraft(changeDecision(evidence, draft, row))} />
        </PlanPanels>
      </div>
    </Stack>
  </form>
}
