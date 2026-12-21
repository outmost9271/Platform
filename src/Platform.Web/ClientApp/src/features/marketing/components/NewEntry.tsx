import { Alert, Box, Group, Input, SegmentedControl, Stack, Text } from '@mantine/core'
import { useRef, useState, type FormEvent } from 'react'
import { getApiErrorMessage, isConflictError, isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { createEntry } from '../api/marketingPlansApi'
import { usePlanForm } from '../hooks/usePlanForm'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { periodFor, planHierarchy, planKinds, type Period, type PlanEntry, type PlanKind, type PlanListResponse } from '../model/plans'
import { PeriodGoal } from './AmountFields'
import type { Dimension } from './PlanGroup'
import { PeriodTools } from './PeriodTools'

export function NewEntry({ initial, userId, data, close, show, refresh }: {
  initial: Period; userId: string; data: PlanListResponse
  close: () => void; show: (entry: PlanEntry, created: boolean) => void; refresh: () => void
}) {
  const text = useBilingualText()
  const { names, periodLabel } = usePlanLabels()
  const today = getBusinessToday()
  const typeLabel = text('计划类型', 'Plan type')
  const [period, setPeriod] = useState(initial)
  const [active, onSelect] = useState<Dimension>('opportunities')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const { existing, missing, parent } = planHierarchy(period, data.items)
  const parentAmount = parent?.opportunityAmount ?? null
  const form = usePlanForm({ userId, period, plan: null, parentAmount, active, onSelect })
  const { commit, confirmLeave } = useWorkspaceGuard(form.dirty, busy)
  const submitBlocked = period.start > today
  const weekly = period.kind === 'week'
  const fill = !weekly && !existing && !missing
  const title = text('新建计划', 'New plan')
  const cancel = () => confirmLeave(close)

  function select(next: Period) {
    setPickerOpen(false)
    if (next.start > today || (next.kind === period.kind && next.start === period.start)) return
    // A different period must never inherit another period's targets or contact selections.
    confirmLeave(() => {
      form.reset()
      onSelect('opportunities')
      setError('')
      setPeriod(next)
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current || pickerOpen || submitBlocked) return
    if (existing) return confirmLeave(() => show(existing, false))
    if (missing) return select(missing)
    if (!weekly && !form.validate(event.currentTarget)) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      const entry = await createEntry(period, data.requestToken, form.draft)
      commit(() => show(entry, true))
    } catch (reason) {
      if (isConflictError(reason) || isResourceUnavailable(reason)) refresh()
      setError(getApiErrorMessage(reason, text('未能确认创建结果，请刷新列表核对。', 'Could not confirm creation. Refresh the list to check.')))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  // Replace rather than nest the form: item editing may itself open a discard prompt.
  if (form.dialog) return form.dialog
  return <DraggableModal opened title={title} size={fill ? 'min(68rem, 90vw)' : '48rem'} busy={busy} onClose={cancel} returnFocus={false}
    withCloseButton={!busy} closeOnEscape={!busy && !pickerOpen} closeOnClickOutside={!busy && !pickerOpen}>
    <form noValidate onSubmit={submit} inert={busy || undefined} aria-busy={busy}>
      <Stack gap="md">
        <Group align="end" gap="md">
          <Stack gap={4} flex="1 1 24rem">
            <Input.Label labelElement="div">{typeLabel}</Input.Label>
            <SegmentedControl<PlanKind> fullWidth aria-label={typeLabel} value={period.kind}
              data={planKinds.map((kind) => ({ value: kind, label: names[kind] }))}
              onChange={(kind) => select(periodFor(kind, period.end < today ? period.start : today))} />
          </Stack>
          <Box flex="1 1 17rem">
            <PeriodTools kind={period.kind} date={period.start} today={today} maxDate={today} onPickerChange={setPickerOpen}
              autoFocus={!fill || active === 'opportunities'} change={(next) => select(periodFor(period.kind, next))} />
          </Box>
        </Group>
        {!existing && !missing && period.end < today && <Alert color="orange">
          {text('该周期已结束，将标记为期后补建。请在完结前核实补报内容。', 'This period has ended. The plan will be marked as a late entry.')}
        </Alert>}
        {parent && (weekly || existing) && <PeriodGoal period={parent} amount={parent.opportunityAmount} />}
        {existing ? <Text size="sm" c="dimmed" role="status">{text('该周期已有计划', 'A plan already exists for this period')}</Text>
          : missing ? <Alert color="orange" role="status">
            {text(`请先为 ${periodLabel(missing)} 创建${names[missing.kind]}，再逐级创建${names[period.kind]}。`,
              `Create the ${names[missing.kind].toLowerCase()} for ${periodLabel(missing)} first.`)}
          </Alert> : weekly ? <Text size="sm" c="dimmed">
            {text('周计划归入周一所在的月份。', 'A week belongs to the month it starts in. ')}
            {period.end < today
              ? text('创建后，打开该周的复盘，点击「返回计划」补填目标和工作安排。', 'After creation, open the weekly review and select Back to plan to add goals and tasks.')
              : text('创建后，点击列表中的周计划填写目标和工作安排。', 'Open the new week in the list to fill in goals and tasks.')}
          </Text> : form.fields}
        {error && !existing && <Alert color="red" role="alert">{error}</Alert>}
        <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={cancel} saving={busy} submitDisabled={submitBlocked}
          submitLabel={existing ? text('定位已有计划', 'Locate existing plan')
            : missing ? text(`切换到${names[missing.kind]}`, `Switch to ${names[missing.kind].toLowerCase()}`) : text('创建', 'Create')} />
      </Stack>
    </form>
  </DraggableModal>
}
