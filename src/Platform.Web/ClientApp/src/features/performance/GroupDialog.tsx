import { Alert, Checkbox, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { membersWithResults, submissionIssue, type Stage, type Workspace } from './model'
import type { PerformanceState } from './usePerformance'

export type GroupAction = 'create' | { type: 'submit' | 'withdraw'; stage: Stage }

export function GroupDialog({ action, data, state, month, close }: {
  action: GroupAction; data: Workspace; state: PerformanceState; month: string; close: () => void
}) {
  const { cycle } = data
  const [copyPrevious, setCopyPrevious] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const withdraw = action !== 'create' && action.type === 'withdraw'
  const plan = action !== 'create' && action.stage === 'plan'
  const reset = withdraw && plan
  const affected = reset && cycle ? membersWithResults(cycle) : 0
  const issue = action !== 'create' && action.type === 'submit' && cycle ? submissionIssue(cycle, action.stage) : undefined
  const title = action === 'create' ? '创建月度绩效表' : `${withdraw ? '撤回' : '提交'}全组${plan ? '计划' : '结果'}`
  const group = data.teamGroups.find((item) => item.id === data.groupId)
  const cancel = () => { if (!state.saving) close() }
  const blocked = !!issue || state.failure?.needsRefresh || (affected > 0 && !confirmed)

  async function submit() {
    if (blocked || state.saving) return
    const saved = await state.execute(action === 'create' ? { type: action, copyPrevious } : action)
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
      {withdraw && cycle && (reset ? <>
        <Text size="sm">撤回后，全组 {cycle.members.length} 人的计划保留并可修改。上级暂时看不到本月考核，重新提交计划后才能填写结果。</Text>
        <Text size="sm" fw={600}>将清空全组的完成情况、自评得分和上级得分，旧页面未保存的结果也会失效。</Text>
        {affected > 0 && <Checkbox label={`确认清空 ${affected} 人已填写的结果，清空后无法恢复`}
          checked={confirmed} disabled={state.saving} onChange={(event) => setConfirmed(event.currentTarget.checked)} />}
      </> : <Text size="sm">撤回后，上级只能看到计划。全组已填写的结果会保留，可修改后再次提交。计划仍然锁定。</Text>)}
      {action !== 'create' && action.type === 'submit' && cycle && <>
        <Text size="sm">本次将向指定上级提交全组 {cycle.members.length} 人的{plan ? '计划' : '结果'}。</Text>
        {plan ? <Text size="sm">提交后锁定计划并开放结果填写。若需修改计划，须先撤回计划并清空全组结果。</Text>
          : <Text size="sm" fw={600}>提交后整表只读。之后可以撤回结果重新填写，但不能再修改计划。</Text>}
        {issue && <Text size="sm" role="alert" c="red">{issue}</Text>}
      </>}
      {state.failure && <Alert role="alert" color={state.failure.needsRefresh ? 'orange' : 'red'}>
        {state.failure.message}{state.failure.needsRefresh && ' 请关闭窗口后刷新核对。'}
      </Alert>}
      <FormActions cancelLabel="取消" onCancel={cancel} saving={state.saving} submitDisabled={blocked}
        submitColor={reset ? 'red' : undefined} submitLabel={action === 'create' ? '创建' : reset ? '清空结果并撤回计划' : title}
        onSubmitClick={() => void submit()} />
    </Stack>
  </DraggableModal>
}
