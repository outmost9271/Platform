import { Alert, Button, Stack } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { getApiErrorMessage, isConflictError } from '@Shared/api/httpError'
import { FormActions } from '@Shared/ui/FormActions'
import { savePlan } from '../api/marketingPlansApi'
import { needsInput, type Period, type Plan, type PlanResponse } from '../model/plans'
import type { PlanSelection } from './PlanGroup'
import { usePlanForm } from '../hooks/usePlanForm'
import { usePlanLabels } from '../hooks/usePlanLabels'
import classes from '../Plans.module.css'

export function PlanEditor({ userId, period, initial, toolbar, active, onSelect, setEditor, onSaved, reload }: PlanSelection & {
  userId: string; period: Period; initial: PlanResponse
  toolbar: ReactNode; setEditor: (snapshot: PlanResponse | undefined) => void
  onSaved: (plan: Plan) => void; reload: () => Promise<void>
}) {
  const text = useBilingualText()
  const form = usePlanForm({ userId, period, plan: initial.plan, parentAmount: initial.parentAmount, active, onSelect })
  const { dirty, firstField } = form
  const feedback = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const pending = initial.plan && needsInput(initial.plan)
  const { action } = usePlanLabels()
  const title = pending ? action(period.kind, '填写', 'Fill') : action(period.kind, '编辑', 'Edit')
  const editingItem = !!form.dialog
  const { confirmLeave } = useWorkspaceGuard(dirty, busy)
  useLayoutEffect(() => { firstField.current?.focus() }, [firstField])
  // Keep a draft tied to its original version, including while a work item is open.
  useLayoutEffect(() => {
    if (pending) setEditor(dirty || editingItem || busy || conflict ? initial : undefined)
  }, [pending, initial, dirty, editingItem, busy, conflict, setEditor])

  function cancel() {
    if (editingItem) return
    confirmLeave(() => {
      form.reset()
      setError('')
      setConflict(false)
      setEditor(undefined)
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current || conflict || editingItem) return
    setError('')
    if (!form.validate(event.currentTarget)) return
    locked.current = true
    setBusy(true)
    try {
      const saved = await savePlan(period, initial, form.draft)
      onSaved(saved)
      notifications.show({ color: 'teal', message: text('计划已保存', 'Plan saved') })
    } catch (reason) {
      if (isConflictError(reason)) setConflict(true)
      else setError(getApiErrorMessage(reason, text('未能确认保存结果，请核对或重试。', 'Could not confirm the save. Check the plan or retry.')))
      requestAnimationFrame(() => feedback.current?.focus())
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  async function refresh() {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    try {
      await reload()
      setEditor(undefined)
    } catch {
      setError(text('无法获取最新计划，请重试。', 'Could not load the latest plan. Please retry.'))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  return <>
    <form noValidate onSubmit={submit} aria-label={title} aria-busy={busy} inert={busy || editingItem || undefined}>
      <Stack gap="md">
        <WorkspaceToolbar actions={
          <FormActions className={classes.actions} gap="sm" cancelLabel={pending ? text('清空', 'Clear') : text('取消', 'Cancel')}
            cancelDisabled={Boolean(pending && !dirty && !form.submitted)} onCancel={cancel}
            submitLabel={action(period.kind, '保存', 'Save')}
            saving={busy} submitDisabled={conflict} />
        }>
          {toolbar}
        </WorkspaceToolbar>
        <div onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && !event.repeat && !event.defaultPrevented) cancel()
        }}>
          {form.fields}
        </div>
        {(error || conflict) && <Stack gap="xs" ref={feedback} tabIndex={-1}>
          {conflict && <Alert color="orange" role="alert">
            {text('计划已被修改。请核对最新版本后再编辑。', 'This plan has changed. Review the latest version before editing.')}
            <Button type="button" variant="subtle" color="red" onClick={() => confirmLeave(() => void refresh())}>
              {text('重新加载计划', 'Reload plan')}
            </Button>
          </Alert>}
          {error && <Alert color="red" role="alert">{error}</Alert>}
        </Stack>}
      </Stack>
    </form>
    {form.dialog}
  </>
}
