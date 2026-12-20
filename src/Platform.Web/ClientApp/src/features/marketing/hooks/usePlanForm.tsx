import { Button, ScrollArea, Text } from '@mantine/core'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { AmountFields } from '../components/AmountFields'
import { PlanTabs, type PlanSelection } from '../components/PlanGroup'
import { PlanItemEditor, useWorkLabels } from '../components/PlanItemEditor'
import { PlanItems, planItems } from '../components/PlanItems'
import { changeWork, initialDraft, validGoals, workLimit, type Period, type Plan } from '../model/plans'

// New entries and existing plans share one draft. Item dialogs never submit the outer form.
export function usePlanForm({ userId, period, plan, parentAmount, active, onSelect }: PlanSelection & {
  userId: string; period: Period; plan: Plan | null; parentAmount: number | null
}) {
  const text = useBilingualText()
  const [original] = useState(() => initialDraft(plan))
  const [draft, setDraft] = useState(original)
  const [submitted, setSubmitted] = useState(false)
  const [row, setRow] = useState<number>()
  const [returnRow, setReturnRow] = useState<number>()
  const addButton = useRef<HTMLButtonElement>(null)
  const firstField = useRef<HTMLInputElement>(null)
  const weekly = period.kind === 'week'
  const labels = useWorkLabels()[active]
  const items = planItems(draft, active)
  const valid = validGoals(period.kind, draft)
  const dirty = JSON.stringify(draft) !== JSON.stringify(original)

  function validate(form: HTMLFormElement) {
    if (valid) return true
    setSubmitted(true)
    onSelect('opportunities')
    requestAnimationFrame(() => form.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus())
    return false
  }
  // Remounted dialogs use Mantine's focus target. Inline editors restore the same field after unlocking.
  const returnIndex = returnRow !== undefined && returnRow < items.length ? returnRow
    : items.length >= workLimit ? workLimit - 1 : undefined
  function editItem(index: number) {
    setReturnRow(index < items.length ? index : undefined)
    setRow(index)
  }
  function closeItem() {
    setRow(undefined)
    if (plan) requestAnimationFrame(() => {
      addButton.current?.closest('[role="tabpanel"]')?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    })
  }
  function reset() {
    setDraft(original)
    setSubmitted(false)
  }

  const fields = <PlanTabs kind={period.kind} active={active} onSelect={onSelect} caption={text('计划安排', 'Planned')} summaries={{
    opportunities: weekly ? String(draft.opportunityItems.length) : valid ? text('已填写', 'Filled') : text('待填写', 'Pending'),
    projects: String(draft.projects.length), breakthroughs: String(draft.breakthroughs.length),
  }}>
    {active === 'opportunities' && <AmountFields period={period} parentAmount={parentAmount} plan={plan} draft={draft}
      change={setDraft} submitted={submitted} firstField={firstField} />}
    {(weekly || active !== 'opportunities') && <>
      <WorkspaceToolbar actions={<Button ref={addButton} data-autofocus={returnIndex === undefined || undefined} variant="light" h="var(--app-toolbar-field-size)" type="button"
        aria-haspopup="dialog" leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />} disabled={items.length >= workLimit}
        onClick={() => editItem(items.length)}>{labels.add}</Button>}>
        <Text size="sm" fw={600} role="status">{text(`计划明细（${items.length}）`, `Planned items (${items.length})`)}</Text>
        {items.length >= workLimit && <Text size="sm" c="dimmed">{text('已达上限', 'Limit reached')}</Text>}
      </WorkspaceToolbar>
      <ScrollArea.Autosize mah={plan ? 'max(13rem, 100dvh - 25rem)' : 'min(40dvh, 22rem)'} offsetScrollbars="y" scrollbarSize={5}>
        <PlanItems dimension={active} work={draft} edit={editItem} returnIndex={returnIndex} />
      </ScrollArea.Autosize>
    </>}
  </PlanTabs>
  const dialog = row !== undefined && <PlanItemEditor userId={userId} period={period} dimension={active} original={items[row]} index={row}
    projects={draft.projects} savedProjects={original.projects} onClose={closeItem} onConfirm={(item, remove) => {
      setDraft(changeWork(draft, item, row, remove))
      closeItem()
    }} />
  return { draft, dirty, submitted, firstField, validate, reset, fields, dialog }
}
