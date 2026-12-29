import { Alert, Checkbox, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { AppMultiSelect } from '@Shared/ui/AppSelect'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { submissionIssue, type Stage, type Workspace } from './model'
import type { PerformanceState } from './usePerformance'

export type GroupAction = 'create' | 'roster' | 'submit'

export function GroupDialog({ action, data, state, month, stage, close }: {
  action: GroupAction; data: Workspace; state: PerformanceState; month: string; stage: Stage; close: () => void
}) {
  const { cycle, candidates } = data
  const [copyPrevious, setCopyPrevious] = useState(false)
  const [memberIds, setMemberIds] = useState(() => {
    if (action !== 'roster' || !cycle) return []
    const eligible = new Set(candidates.map(({ id }) => id))
    // When leadership changes, the active leader (not the previous month's) manages this draft.
    return [data.selfId, ...cycle.members.map(({ id }) => id).filter((id) => id !== data.selfId && eligible.has(id))]
  })
  const removed = action === 'roster' ? cycle?.members.filter((member) => !memberIds.includes(member.id)) ?? [] : []
  const changed = action === 'roster' && (removed.length > 0 || memberIds.length !== cycle?.members.length)
  const { confirmLeave } = useWorkspaceGuard(changed, state.saving)
  const plan = stage === 'plan'
  const issue = action === 'submit' && cycle ? submissionIssue(cycle, stage) : undefined
  const submitLabel = action === 'create' ? '创建' : action === 'roster' ? '保存参与人' : `提交全组${plan ? '计划' : '结果'}`
  const title = action === 'create' ? '创建月度绩效表' : action === 'roster' ? '调整参与人' : submitLabel
  const group = data.teamGroups.find((item) => item.id === data.groupId)
  const cancel = () => confirmLeave(close)

  async function submit() {
    if (issue || state.saving || state.failure?.needsRefresh) return
    if (action === 'roster' && (!cycle || !changed || !memberIds.includes(data.selfId))) return
    const saved = await state.execute(action === 'create' ? { type: action, copyPrevious }
      : action === 'roster' ? { type: action, memberIds } : { type: action, stage })
    if (saved) close()
  }

  return <DraggableModal opened title={title} onClose={cancel} busy={state.saving} size={action === 'roster' ? 'lg' : 'md'}
    withCloseButton={!state.saving} closeOnClickOutside={!state.saving} closeOnEscape={!state.saving}>
    <Stack>
      <Text fw={600} style={{ overflowWrap: 'anywhere' }}>{group?.name} · {month}</Text>
      {action === 'create' && <>
        <Checkbox label="复制上月计划" checked={copyPrevious} onChange={(event) => setCopyPrevious(event.currentTarget.checked)} />
        <Text size="sm" c="dimmed">只复制计划，不带入完成情况和评分。首次提交计划前可调整参与人。</Text>
      </>}
      {action === 'roster' && cycle && <>
        <AppMultiSelect label="当月参与人" searchable data-autofocus value={memberIds} nothingFoundMessage="没有匹配的组员"
          description="组长必须参与。首次提交计划后，不能再调整当月参与人。"
          data={candidates.map(({ id, name, position }) => ({ value: id, disabled: id === data.selfId,
            label: `${name}${position ? ` · ${position}` : ''}${id === data.selfId ? '（组长）' : ''}` }))}
          onChange={(ids) => setMemberIds(ids.includes(data.selfId) ? ids : [data.selfId, ...ids])} />
        {removed.length > 0 && <Text size="sm" c="red">保存后将从当月绩效表移除以下成员及其项目：{removed.map((m) => m.name).join('、')}。</Text>}
      </>}
      {action === 'submit' && cycle && <>
        <Text size="sm">本次将向指定上级提交全组 {cycle.members.length} 人的{plan ? '计划' : '结果'}。</Text>
        {plan && !cycle.planSubmitted && <Text size="sm">提交后锁定参与人，开放结果填写。首次提交结果前仍可修改和重新提交计划。</Text>}
        {!plan && !cycle.resultSubmitted && <Text size="sm" fw={600}>首次提交结果后将锁定全组计划，只能修改和重新提交结果。</Text>}
        {issue && <Text size="sm" role="alert" c="red">{issue}</Text>}
      </>}
      {state.failure && <Alert role="alert" color={state.failure.needsRefresh ? 'orange' : 'red'}>
        {state.failure.message}{state.failure.needsRefresh && ' 请关闭窗口后刷新核对。'}
      </Alert>}
      <FormActions cancelLabel="取消" onCancel={cancel} submitLabel={submitLabel} saving={state.saving}
        submitDisabled={!!issue || state.failure?.needsRefresh || (action === 'roster' && !changed)} onSubmitClick={() => void submit()} />
    </Stack>
  </DraggableModal>
}
