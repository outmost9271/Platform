import { Alert, Button, ScrollArea, SimpleGrid, Stack, Text, TextInput } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { getApiErrorMessage, isConflictError } from '@Shared/api/httpError'
import { FormActions } from '@Shared/ui/FormActions'
import { formatMoney } from '@Shared/utils/currency'
import { savePlan } from '../api/marketingPlansApi'
import {
  changeWork, initialDraft, needsInput, shareOfGoal, sumOpportunityAmounts, validPlanAmount, workLimit,
  type Period, type Plan, type PlanResponse,
} from '../model/plans'
import { PlanTabs, type PlanSelection } from './PlanGroup'
import { WeeklyItems, weeklyItems } from './WeeklyItems'
import { WeeklyItemEditor, useWorkLabels } from './WeeklyItemEditor'
import { AmountFields } from './AmountFields'
import { usePlanLabels } from '../hooks/usePlanLabels'
import classes from '../Plans.module.css'

export function PlanEditor({ userId, period, initial, toolbar, active, onSelect, setEditor, onSaved, reload }: PlanSelection & {
  userId: string; period: Period; initial: PlanResponse
  toolbar: ReactNode; setEditor: (snapshot: PlanResponse | undefined) => void
  onSaved: (plan: Plan) => void; reload: () => Promise<void>
}) {
  const text = useBilingualText()
  const [original] = useState(() => initialDraft(initial.plan))
  const [draft, setDraft] = useState(original)
  const [row, setRow] = useState<number>()
  const trigger = useRef<HTMLButtonElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const firstField = useRef<HTMLInputElement>(null)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const weekly = period.kind === 'week'
  const pending = initial.plan && needsInput(initial.plan)
  const { action } = usePlanLabels()
  const title = pending ? action(period.kind, '填写', 'Fill') : action(period.kind, '编辑', 'Edit')
  const labels = useWorkLabels()[active]
  const items = weeklyItems(draft, active)
  const editingItem = row !== undefined
  const dirty = JSON.stringify(draft) !== JSON.stringify(original)
  const { confirmLeave } = useWorkspaceGuard(dirty, busy)
  useLayoutEffect(() => { firstField.current?.focus() }, [])
  // Keep a draft tied to its original version, including while a work item is open.
  useLayoutEffect(() => {
    if (pending) setEditor(dirty || editingItem || busy || conflict ? initial : undefined)
  }, [pending, initial, dirty, editingItem, busy, conflict, setEditor])

  function editItem(index: number, button: HTMLButtonElement) {
    trigger.current = button
    setRow(index)
  }
  function closeItem() {
    setRow(undefined)
    requestAnimationFrame(() => {
      const button = trigger.current
      if (button?.isConnected && !button.disabled) button.focus()
      else addButton.current?.focus()
    })
  }
  function cancel() {
    if (editingItem) return
    confirmLeave(() => {
      setDraft(original)
      setSubmitted(false)
      setError('')
      setConflict(false)
      setEditor(undefined)
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current || conflict || editingItem) return
    setSubmitted(true)
    setError('')
    if (!validPlanAmount(draft.amount)) {
      onSelect('opportunities')
      requestAnimationFrame(() => firstField.current?.focus())
      return
    }
    locked.current = true
    setBusy(true)
    try {
      const saved = await savePlan(period, initial, draft)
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

  const actual = initial.plan?.opportunities ?? []
  const amount = sumOpportunityAmounts(actual)
  const share = shareOfGoal(amount, initial.parentAmount)
  return <>
    <form noValidate onSubmit={submit} aria-label={title} aria-busy={busy} inert={busy || editingItem || undefined}>
      <Stack gap="md">
        <WorkspaceToolbar actions={
          <FormActions className={classes.actions} gap="sm" cancelLabel={pending ? text('清空', 'Clear') : text('取消', 'Cancel')}
            cancelDisabled={Boolean(pending && !dirty && !submitted)} onCancel={cancel}
            submitLabel={action(period.kind, '保存', 'Save')}
            saving={busy} submitDisabled={conflict} />
        }>
          {toolbar}
        </WorkspaceToolbar>
        <div onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && !event.repeat && !event.defaultPrevented) cancel()
        }}>
          {!weekly ? <AmountFields period={period} parentAmount={initial.parentAmount} value={draft} submitted={submitted}
            amountRef={firstField} change={(next) => setDraft({ ...draft, ...next })} />
            : <PlanTabs active={active} onSelect={onSelect} caption={text('计划数量', 'Planned')} summaries={{
              opportunities: String(draft.opportunityItems.length), projects: String(draft.projects.length),
              breakthroughs: String(draft.breakthroughs.length),
            }}>
              {active === 'opportunities' && <Stack gap="xs">
                <SimpleGrid cols={4} spacing="lg">
                  <TextInput ref={firstField} required inputMode="decimal" label={text('业绩目标（元）', 'Performance goal (CNY)')}
                    value={draft.amount} placeholder={text('填写本周目标', 'Enter weekly goal')}
                    onChange={(event) => setDraft({ ...draft, amount: event.currentTarget.value })}
                    error={submitted && !validPlanAmount(draft.amount) && text('请输入 0 至 9999999999.99 的金额，最多两位小数',
                      'Enter 0–9999999999.99 with up to two decimal places')} />
                  <TextInput readOnly variant="unstyled" label={text('商机数量', 'Opportunity count')} value={actual.length} />
                  <TextInput readOnly variant="unstyled" label={text('商机金额（元）', 'Opportunity amount (CNY)')} value={formatMoney(amount)} />
                  <TextInput readOnly variant="unstyled" label={text('占月目标', 'Share of monthly goal')} value={share ? `${share}%` : '—'} />
                </SimpleGrid>
                <Text size="sm" c="dimmed">{text('商机数量和金额按本周新建且由我负责的项目统计。',
                  'Actuals count projects created this week that you own.')}
                  {initial.parentAmount !== null && text(`月目标：${formatMoney(initial.parentAmount)}`, ` Monthly goal: ${formatMoney(initial.parentAmount)}`)}</Text>
              </Stack>}
              <WorkspaceToolbar actions={<Button ref={addButton} variant="light" h="var(--app-toolbar-field-size)" type="button"
                aria-haspopup="dialog" leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />} disabled={items.length >= workLimit}
                onClick={(event) => editItem(items.length, event.currentTarget)}>{labels.add}</Button>}>
                <Text size="sm" fw={600} role="status">{text(`计划明细（${items.length}）`, `Planned items (${items.length})`)}</Text>
                {items.length >= workLimit && <Text size="sm" c="dimmed">{text('已达上限', 'Limit reached')}</Text>}
              </WorkspaceToolbar>
              <ScrollArea.Autosize mah="max(13rem, 100dvh - 25rem)" offsetScrollbars="y" scrollbarSize={5}>
                <WeeklyItems dimension={active} work={draft} edit={editItem} />
              </ScrollArea.Autosize>
            </PlanTabs>}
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
    {editingItem && <WeeklyItemEditor userId={userId} week={period} dimension={active} original={items[row]} index={row}
      projects={draft.projects} savedProjects={original.projects} onClose={closeItem} onConfirm={(item, remove) => {
        setDraft(changeWork(draft, item, row, remove))
        closeItem()
      }} />}
  </>
}
