import { Alert, Button, ScrollArea, Stack, Text } from '@mantine/core'
import { useState, type ReactNode } from 'react'
import { projectsBaseUrl } from '@Features/projects/public/customerRecords'
import { isNotFoundError } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { useBoardRead } from '../hooks/useBoardRead'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { workKey } from '../model/carryWork'
import type { NamedRecord, Period, PlanWork, ProjectItem, WorkItem } from '../model/plans'
import { usePlanGroups, type Dimension } from './PlanGroup'
import { PlanItemEditor } from './PlanItemEditor'
import { PlanItems, planItems } from './PlanItems'

type Props = {
  userId: string; period: Period; dimension: Dimension; draft: PlanWork; savedProjects: ProjectItem[]
  onClose: () => void; onConfirm: (item: WorkItem, source: WorkItem) => void
}

type LiveProject = NamedRecord & { code: string; result: string; stage: number; stagePath: number[] }

// Resolve by ID, not by a possibly renamed customer or project, and only for the selected row.
function CarrySelection({ userId, period, dimension, source, draft, savedProjects, onClose, onConfirm }: Props & { source: WorkItem }) {
  const text = useBilingualText()
  const project = 'id' in source
  const projects = useBoardRead<LiveProject>(project ? `${projectsBaseUrl}/${encodeURIComponent(source.id)}` : null, userId, false)
  const customers = useBoardRead<NamedRecord[]>(project ? null : `${projectsBaseUrl}/customers?selectedId=${encodeURIComponent(source.customerId)}`, userId, false)
  const read = project ? projects : customers
  const live = projects.data
  const customer = project ? undefined : customers.data?.find(({ id }) => id === source.customerId)
  const description = source.description
  let prefill: WorkItem | undefined
  if (project && live?.id === source.id && live.result === 'open' && live.stage !== 6 && live.stagePath?.includes(live.stage)) {
    prefill = { id: live.id, name: live.name, code: live.code, currentStage: live.stage, stagePath: live.stagePath, targetStage: 0, description }
  } else if (!project && customer?.name.trim()) {
    const fields = { customerId: customer.id, customerName: customer.name, description }
    prefill = 'contacts' in source ? { ...fields, contacts: source.contacts } : { ...fields, name: source.name, amount: source.amount }
  }
  const error = read.error && !isNotFoundError(read.error) && <ReadError error={read.error} loading={read.isValidating} retry={() => void read.mutate()} />
  if (!prefill) return <DraggableModal opened title={text('核实上期事项', 'Check previous item')} size="lg" returnFocus={false} onClose={onClose}>
    <Stack gap="md">
      {error || (read.data || isNotFoundError(read.error) ? <Alert color="orange">
        {project ? text('项目已完结或已失效，无法带入。', 'This project is closed or unavailable.')
          : text('客户已失效，无法带入。', 'This customer is no longer available.')}
      </Alert> : <WorkspacePending />)}
      <Button type="button" variant="default" ms="auto" onClick={onClose}>{text('返回选择', 'Back to selection')}</Button>
    </Stack>
  </DraggableModal>

  const items = planItems(draft, dimension)
  return <PlanItemEditor userId={userId} period={period} dimension={dimension} index={items.length} work={draft}
    savedProjects={savedProjects} onClose={onClose} onConfirm={(item) => onConfirm(item, source)}
    carry={{ prefill, error, checking: read.isValidating, duplicate: (item) => items.some((other) => workKey(other) === workKey(item)) }} />
}

// Replace the picker with the editor. A discard prompt remains the only possible second layer.
export function CarryWork({ previous, work, feedback, ...props }: Props & { previous?: Period; work: PlanWork; feedback: ReactNode }) {
  const text = useBilingualText()
  const { periodLabel } = usePlanLabels()
  const { label } = usePlanGroups()[props.dimension]
  const [selected, setSelected] = useState<string>()
  const [returnIndex, setReturnIndex] = useState(0)
  const items = planItems(work, props.dimension)
  const source = items[returnIndex]
  if (source && selected === workKey(source)) return <CarrySelection {...props} source={source} onClose={() => setSelected(undefined)} />
  return <DraggableModal opened title={text(`从上期带入${label}`, `Carry over ${label.toLowerCase()}`)} size="min(60rem, 90vw)"
    returnFocus={false} onClose={props.onClose}>
    <Stack gap="md">
      {feedback}
      {previous && items.length ? <>
        <Text size="sm" c="dimmed">{periodLabel(previous)} · {props.dimension === 'projects'
          ? text('表中为上期阶段，选择项目后请按最新进度重选目标阶段。', 'Stages shown are from the previous plan. Choose a new target based on current progress.')
          : text('选择一项，核对后加入本期草稿。', 'Select one item to review before adding it to this draft.')}</Text>
        <ScrollArea.Autosize mah="clamp(11rem, 100dvh - 20rem, 34rem)" offsetScrollbars="y" scrollbarSize={5}>
          <PlanItems work={work} dimension={props.dimension} returnIndex={returnIndex} edit={(index) => {
            setReturnIndex(index)
            setSelected(workKey(items[index]))
          }} />
        </ScrollArea.Autosize>
      </> : !feedback && <Text size="sm">{text('暂无可带入的事项。', 'No items available to carry over.')}</Text>}
      <Button type="button" variant="default" ms="auto" onClick={props.onClose}>{text('取消', 'Cancel')}</Button>
    </Stack>
  </DraggableModal>
}
