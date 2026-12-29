import { Alert, Checkbox, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { submissionIssue, type Stage, type Workspace } from './model'
import type { PerformanceState } from './usePerformance'

export type GroupAction = 'create' | 'submit'

export function GroupDialog({ action, data, state, month, stage, close }: {
  action: GroupAction; data: Workspace; state: PerformanceState; month: string; stage: Stage; close: () => void
}) {
  const { cycle } = data
  const [copyPrevious, setCopyPrevious] = useState(false)
  const plan = stage === 'plan'
  const issue = action === 'submit' && cycle ? submissionIssue(cycle, stage) : undefined
  const submitLabel = action === 'create' ? '创建' : `提交全组${plan ? '计划' : '结果'}`
  const title = action === 'create' ? '创建月度绩效表' : submitLabel
  const group = data.teamGroups.find((item) => item.id === data.groupId)
  const cancel = () => { if (!state.saving) close() }

  async function submit() {
    if (issue || state.saving || state.failure?.needsRefresh) return
    const saved = await state.execute(action === 'create' ? { type: action, copyPrevious } : { type: action, stage })
    if (saved) close()
  }

  return <DraggableModal opened title={title} onClose={cancel} busy={state.saving} size="md"
    withCloseButton={!state.saving} closeOnClickOutside={!state.saving} closeOnEscape={!state.saving}>
    <Stack>
      <Text fw={600} style={{ overflowWrap: 'anywhere' }}>{group?.name} · {month}</Text>
      {action === 'create' && <>
        <Checkbox label="复制上月计划" checked={copyPrevious} onChange={(event) => setCopyPrevious(event.currentTarget.checked)} />
        <Text size="sm" c="dimmed">只复制计划，不带入完成情况和评分。</Text>
      </>}
      {action === 'submit' && cycle && <>
        <Text size="sm">本次将向指定上级提交全组 {cycle.members.length} 人的{plan ? '计划' : '结果'}。</Text>
        {plan && !cycle.planSubmitted && <Text size="sm">提交后开放结果填写。首次提交结果前仍可修改和重新提交计划。</Text>}
        {!plan && !cycle.resultSubmitted && <Text size="sm" fw={600}>首次提交结果后将锁定全组计划，只能修改和重新提交结果。</Text>}
        {issue && <Text size="sm" role="alert" c="red">{issue}</Text>}
      </>}
      {state.failure && <Alert role="alert" color={state.failure.needsRefresh ? 'orange' : 'red'}>
        {state.failure.message}{state.failure.needsRefresh && ' 请关闭窗口后刷新核对。'}
      </Alert>}
      <FormActions cancelLabel="取消" onCancel={cancel} submitLabel={submitLabel} saving={state.saving}
        submitDisabled={!!issue || state.failure?.needsRefresh} onSubmitClick={() => void submit()} />
    </Stack>
  </DraggableModal>
}
