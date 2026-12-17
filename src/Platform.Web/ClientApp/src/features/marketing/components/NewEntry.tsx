import { Alert, Stack, Text } from '@mantine/core'
import { useRef, useState, type FormEvent } from 'react'
import { validOpportunityAmount } from '@Features/projects/public/opportunity'
import { getApiErrorMessage, isConflictError, isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { createEntry } from '../api/marketingPlansApi'
import { usePlanLabels } from '../hooks/usePlanLabels'
import {
  amountFromPercentage, needsInput, periodFor, planHierarchy, type AmountDraft, type Period, type PlanEntry, type PlanListResponse,
} from '../model/plans'
import { AmountFields, PeriodGoal } from './AmountFields'
import { PeriodTools, withinParent } from './PeriodTools'

export function NewEntry({ initial, parent, data, close, show, refresh }: {
  initial: Period; parent?: Period; data: PlanListResponse
  close: () => void; show: (entry: PlanEntry, created: boolean) => void; refresh: () => void
}) {
  const text = useBilingualText()
  const { names, action, periodLabel } = usePlanLabels()
  const [period, setPeriod] = useState(initial)
  const [draft, setDraft] = useState<AmountDraft>({ amount: '' })
  const [pickerOpen, setPickerOpen] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const { commit, confirmLeave } = useWorkspaceGuard(Boolean(draft.amount || draft.percentage), busy)
  const { existing, missing, parentAmount } = planHierarchy(period, data.items)
  const year = parent && parent.kind !== 'year' && planHierarchy(periodFor('year', parent.start), data.items).existing
  // A missing ancestor can be created in place only when the dialog is not tied to a row.
  const submitBlocked = !withinParent(period, parent) || Boolean(parent && missing && !existing)
  const weekly = period.kind === 'week'
  const title = action(period.kind, '新建', 'New')
  const cancel = () => confirmLeave(close)
  // If the period or list changes, a percentage must follow the currently displayed parent.
  const goal = draft.percentage === undefined ? draft : parentAmount
    ? { percentage: draft.percentage, amount: amountFromPercentage(draft.percentage, parentAmount) } : { amount: '' }

  function select(next: Period) {
    setPickerOpen(false)
    if (!withinParent(next, parent)) return
    setSubmitted(false)
    setError('')
    setPeriod(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current || pickerOpen || submitBlocked) return
    if (existing) return confirmLeave(() => show(existing, false))
    if (missing) return confirmLeave(() => { setDraft({ amount: '' }); select(missing) })
    if (!weekly && !validOpportunityAmount(goal.amount)) {
      setSubmitted(true)
      const form = event.currentTarget
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    locked.current = true
    setBusy(true)
    setError('')
    try {
      const entry = await createEntry(period, data.requestToken, goal.amount)
      commit(() => show(entry, true))
    } catch (reason) {
      if (isConflictError(reason) || isResourceUnavailable(reason)) refresh()
      setError(getApiErrorMessage(reason, text('未能确认创建结果，请刷新列表核对。', 'Could not confirm creation. Refresh the list to check.')))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  return <DraggableModal opened title={title} size="md" busy={busy} onClose={cancel} returnFocus={false}
    withCloseButton={!busy} closeOnEscape={!busy && !pickerOpen} closeOnClickOutside={!busy && !pickerOpen}>
    <form noValidate onSubmit={submit} inert={busy || undefined} aria-busy={busy}>
      <Stack gap="sm">
        <PeriodTools kind={period.kind} date={period.start} parent={parent} today={getBusinessToday()} onPickerChange={setPickerOpen}
          change={(next) => select(periodFor(period.kind, next))} />
        {year && <PeriodGoal period={year} amount={needsInput(year) ? null : year.opportunityAmount} />}
        {parent && (weekly || existing || missing) && <PeriodGoal period={parent} amount={parentAmount} />}
        {existing ? <Text size="sm" c="dimmed" role="status">{text('该周期已有计划', 'A plan already exists for this period')}</Text>
          : missing ? <Alert color="orange" role="status">
            {text(`请先为 ${periodLabel(missing)} 创建${names[missing.kind]}，再逐级创建${names[period.kind]}。`,
              `Create the ${names[missing.kind].toLowerCase()} for ${periodLabel(missing)} first.`)}
          </Alert> : weekly ? <Text size="sm" c="dimmed">
            {parent && text('周计划归入周一所在的月份。', 'A week belongs to the month it starts in. ')}
            {text('创建后，点击列表中的周计划填写目标和工作安排。', 'Open the new week in the list to fill in goals and tasks.')}
          </Text> : <AmountFields period={period} parentAmount={parentAmount} value={goal} change={setDraft} submitted={submitted} />}
        {error && !existing && <Alert color="red" role="alert">{error}</Alert>}
        <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={cancel} saving={busy} submitDisabled={submitBlocked}
          submitLabel={existing ? text('定位已有计划', 'Locate existing plan')
            : missing && !parent ? action(missing.kind, '新建', 'New') : text('创建', 'Create')} />
      </Stack>
    </form>
  </DraggableModal>
}
