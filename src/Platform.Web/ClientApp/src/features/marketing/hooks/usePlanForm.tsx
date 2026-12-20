import { Button, ScrollArea, Text } from '@mantine/core'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState } from 'react'
import useSWR from 'swr'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError } from '@Shared/layout/ReadFeedback'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { entriesUrl, plansUrl } from '../api/marketingPlansApi'
import { AmountFields } from '../components/AmountFields'
import { CarryWork } from '../components/CarryWork'
import { PlanTabs, type PlanSelection } from '../components/PlanGroup'
import { PlanItemEditor, useWorkLabels } from '../components/PlanItemEditor'
import { PlanItems, planItems } from '../components/PlanItems'
import { carryCandidates, previousEntry, workKey, type CarryEntries, type CarryReview } from '../model/carryWork'
import { changeWork, initialDraft, validGoals, workLimit, type Period, type Plan, type WorkItem } from '../model/plans'
import { useBoardRead } from './useBoardRead'

// New entries and existing plans share one draft. Item dialogs never submit the outer form.
export function usePlanForm({ userId, period, plan, parentAmount, active, onSelect }: PlanSelection & {
  userId: string; period: Period; plan: Plan | null; parentAmount: number | null
}) {
  const text = useBilingualText()
  const [original] = useState(() => initialDraft(plan))
  const [draft, setDraft] = useState(original)
  const [submitted, setSubmitted] = useState(false)
  const [row, setRow] = useState<number | 'carry'>()
  const [returnRow, setReturnRow] = useState<number | 'carry'>()
  const [sources, setSources] = useState(() => new Map<WorkItem, string>())
  const addButton = useRef<HTMLButtonElement>(null)
  const firstField = useRef<HTMLInputElement>(null)
  const weekly = period.kind === 'week'
  const labels = useWorkLabels()[active]
  const items = planItems(draft, active)
  // NewEntry already has the owner's list mounted. Editing needs one read, not a lookup per work category.
  const entries = useSWR<CarryEntries>(plan || !weekly ? [entriesUrl, userId] : null, () => loadModule(entriesUrl), {
    revalidateIfStale: !!plan, refreshInterval: 0, keepPreviousData: false, shouldRetryOnError: false, dedupingInterval: 0,
  })
  const previous = isResourceUnavailable(entries.error) ? undefined : previousEntry(entries.data, period, plan)
  const review = useBoardRead<CarryReview>(previous ? `${plansUrl}/${encodeURIComponent(previous.id)}/review` : null, userId, false)
  const candidates = carryCandidates(previous, review.data, draft, original.projects, sources)
  const count = planItems(candidates, active).length
  const failure = entries.error ? entries : review
  const feedback = failure.error && <ReadError error={failure.error} loading={failure.isValidating} retry={() => void failure.mutate()} />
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
  const returnIndex = typeof returnRow === 'number' && returnRow < items.length ? returnRow
    : items.length >= workLimit ? workLimit - 1 : undefined
  const returnToCarry = returnRow === 'carry' && count > 0 && items.length < workLimit
  function editItem(index: number | 'carry') {
    setReturnRow(index === 'carry' || index < items.length ? index : undefined)
    setRow(index)
  }
  function closeItem() {
    setRow(undefined)
    if (plan) requestAnimationFrame(() => {
      addButton.current?.closest('[role="tabpanel"]')?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    })
  }
  function confirmItem(item: WorkItem, remove = false, source?: WorkItem) {
    const index = typeof row === 'number' ? row : items.length
    const previousItem = items[index]
    // Keep the source reserved even if its name or contacts are edited, until the draft row is removed.
    const key = source ? workKey(source) : sources.get(previousItem)
    if (key) {
      const next = new Map(sources)
      next.delete(previousItem)
      if (!remove) next.set(item, key)
      setSources(next)
    }
    if (source) setReturnRow(index)
    setDraft(changeWork(draft, item, index, remove))
    closeItem()
  }
  function reset() {
    setSources(new Map())
    setReturnRow(undefined)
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
      <WorkspaceToolbar actions={<>
        {count > 0 && <Button type="button" variant="default" h="var(--app-toolbar-field-size)" aria-haspopup="dialog"
          data-autofocus={returnToCarry || undefined} disabled={items.length >= workLimit} onClick={() => editItem('carry')}>
          {text(`从上期带入（${count}）`, `Carry over (${count})`)}
        </Button>}
        <Button ref={addButton} data-autofocus={(!returnToCarry && returnIndex === undefined) || undefined} variant="light" h="var(--app-toolbar-field-size)" type="button"
          aria-haspopup="dialog" leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />} disabled={items.length >= workLimit}
          onClick={() => editItem(items.length)}>{labels.add}</Button>
      </>}>
        <Text size="sm" fw={600} role="status">{text(`计划明细（${items.length}）`, `Planned items (${items.length})`)}</Text>
        {items.length >= workLimit && <Text size="sm" c="dimmed">{text('已达上限', 'Limit reached')}</Text>}
      </WorkspaceToolbar>
      {feedback}
      <ScrollArea.Autosize mah={plan ? 'max(13rem, 100dvh - 25rem)' : 'min(40dvh, 22rem)'} offsetScrollbars="y" scrollbarSize={5}>
        <PlanItems dimension={active} work={draft} edit={editItem} returnIndex={returnIndex} />
      </ScrollArea.Autosize>
    </>}
  </PlanTabs>
  const dialog = row === 'carry' ? <CarryWork key={previous?.id} userId={userId} period={period} dimension={active} draft={draft} savedProjects={original.projects}
    previous={previous} work={candidates} feedback={feedback} onClose={closeItem} onConfirm={(item, source) => confirmItem(item, false, source)} />
    : row !== undefined && <PlanItemEditor userId={userId} period={period} dimension={active} original={items[row]} index={row}
      projects={draft.projects} savedProjects={original.projects} onClose={closeItem} onConfirm={confirmItem} />
  return { draft, dirty, submitted, firstField, validate, reset, fields, dialog }
}
