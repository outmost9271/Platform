import { Alert, Button, Stack, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { getApiErrorMessage, isConflictError } from '@Shared/api/httpError'
import { savePlan } from '../api/marketingPlansApi'
import type { Period, Plan, PlanResponse } from '../model/plans'
import type { PlanSelection } from './PlanGroup'
import { usePlanForm } from '../hooks/usePlanForm'

export function PlanEditor({ userId, period, initial, toolbar, active, onSelect, onSaved, reload }: PlanSelection & {
  userId: string; period: Period; initial: PlanResponse; toolbar: ReactNode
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
  const editingItem = !!form.dialog
  const { confirmLeave } = useWorkspaceGuard(dirty, busy)
  useLayoutEffect(() => { firstField.current?.focus() }, [firstField])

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
    } catch {
      setError(text('无法获取最新计划，请重试。', 'Could not load the latest plan. Please retry.'))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  return <>
    <form noValidate onSubmit={submit} aria-label={text('计划制定', 'Plan editor')} aria-busy={busy} inert={busy || editingItem || undefined}>
      <Stack gap="md">
        <WorkspaceToolbar actions={<>
          {dirty && <Text size="sm" c="dimmed">{text('未保存', 'Unsaved')}</Text>}
          <Button type="submit" h="var(--app-toolbar-field-size)" loading={busy} disabled={conflict}>{text('保存', 'Save')}</Button>
        </>}>
          {toolbar}
        </WorkspaceToolbar>
        {form.fields}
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
