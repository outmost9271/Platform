import { Alert, Box, Group, Input, SegmentedControl, Stack } from '@mantine/core'
import { useRef, useState, type FormEvent } from 'react'
import { getApiErrorMessage, isConflictError, isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { createEntry } from '../api/marketingPlansApi'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { periodFor, planHierarchy, planKinds, type Period, type PlanEntry, type PlanKind, type PlanListResponse } from '../model/plans'
import { PeriodTools } from './PeriodTools'

export function NewEntry({ initial, data, close, onCreated, refresh }: {
  initial: Period; data: PlanListResponse
  close: () => void; onCreated: (entry: PlanEntry) => void; refresh: () => void
}) {
  const text = useBilingualText()
  const { names, periodLabel } = usePlanLabels()
  const today = getBusinessToday()
  const typeLabel = text('计划类型', 'Plan type')
  const [period, setPeriod] = useState(initial)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const { existing, missing } = planHierarchy(period, data.items)
  const { commit } = useWorkspaceGuard(false, busy)
  const blocked = period.start > today || Boolean(existing || missing)

  function select(next: Period) {
    setPickerOpen(false)
    if (next.start > today || locked.current) return
    setError('')
    setPeriod(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current || pickerOpen || blocked) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      const entry = await createEntry(period, data.requestToken)
      commit(() => onCreated(entry))
    } catch (reason) {
      if (isConflictError(reason) || isResourceUnavailable(reason)) refresh()
      setError(getApiErrorMessage(reason, text('未能确认创建结果，请刷新列表核对。', 'Could not confirm creation. Refresh the list to check.')))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  return <DraggableModal opened title={text('新建计划', 'New plan')} size="48rem" busy={busy} onClose={close} returnFocus={false}
    withCloseButton={false} closeOnEscape={!busy && !pickerOpen} closeOnClickOutside={!busy && !pickerOpen}>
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
              change={(next) => select(periodFor(period.kind, next))} />
          </Box>
        </Group>
        {existing ? <Alert color="orange" role="status">
          {text('该周期已有计划，请选择其他周期。', 'A plan already exists. Choose another period.')}
        </Alert> : missing ? <Alert color="orange" role="status">
          {text(`请先创建 ${periodLabel(missing)} 的${names[missing.kind]}。`,
            `Create the ${names[missing.kind].toLowerCase()} for ${periodLabel(missing)} first.`)}
        </Alert> : error && <Alert color="red" role="alert">{error}</Alert>}
        <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={close} saving={busy} submitDisabled={blocked}
          submitLabel={text('创建', 'Create')} />
      </Stack>
    </form>
  </DraggableModal>
}
