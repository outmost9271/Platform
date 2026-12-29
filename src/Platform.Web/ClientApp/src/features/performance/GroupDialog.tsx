import { Alert, Checkbox, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { membersWithResults, submissionIssue, submissionLabel, type Workspace } from './model'
import type { PerformanceState } from './usePerformance'

export type GroupAction = 'create' | 'revise' | 'submit'

export function GroupDialog({ action, data, state, month, close }: {
  action: GroupAction; data: Workspace; state: PerformanceState; month: string; close: () => void
}) {
  const { cycle } = data
  const [copyPrevious, setCopyPrevious] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const revise = action === 'revise'
  const stage = cycle?.planSubmitted ? 'result' : 'plan'
  const affected = revise && cycle ? membersWithResults(cycle) : 0
  const issue = action === 'submit' && cycle ? submissionIssue(cycle, stage) : undefined
  const title = revise ? '修订全组计划' : action === 'submit' && cycle ? submissionLabel(cycle) : '创建月度绩效表'
  const group = data.teamGroups.find((item) => item.id === data.groupId)
  const cancel = () => { if (!state.saving) close() }
  const blocked = !!issue || state.failure?.needsRefresh || (affected > 0 && !confirmed)

  async function submit() {
    if (blocked || state.saving) return
    const saved = await state.execute(action === 'create' ? { type: action, copyPrevious }
      : action === 'submit' ? { type: action, stage } : { type: action })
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
      {revise && cycle && <>
        <Text size="sm">全组 {cycle.members.length} 人的计划将重新开放编辑。上级仍可查看原计划，重新提交后才会看到新计划。</Text>
        <Text size="sm" fw={600}>将清空全组的完成情况、自评得分和上级得分，旧页面未保存的结果也会失效。</Text>
        {affected > 0 && <Checkbox label={`确认清空 ${affected} 人已填写的结果，清空后无法恢复`}
          checked={confirmed} disabled={state.saving} onChange={(event) => setConfirmed(event.currentTarget.checked)} />}
      </>}
      {action === 'submit' && cycle && <>
        <Text size="sm">本次将向指定上级提交全组 {cycle.members.length} 人的{stage === 'plan' ? '计划' : '结果'}。</Text>
        {stage === 'plan' ? <Text size="sm">{cycle.revisingPlan ? '新计划将替换上级看到的原计划。' : ''}提交后锁定计划并开放结果填写。</Text>
          : cycle.resultSubmitted ? <Text size="sm">上级将看到本次提交的结果，不再显示上一次的结果。</Text>
            : <Text size="sm" fw={600}>首次提交结果后，计划永久锁定。结果仍可修改，重新提交后上级才能看到更新。</Text>}
        {issue && <Text size="sm" role="alert" c="red">{issue}</Text>}
      </>}
      {state.failure && <Alert role="alert" color={state.failure.needsRefresh ? 'orange' : 'red'}>
        {state.failure.message}{state.failure.needsRefresh && ' 请关闭窗口后刷新核对。'}
      </Alert>}
      <FormActions cancelLabel="取消" onCancel={cancel} saving={state.saving} submitDisabled={blocked}
        submitColor={revise ? 'red' : undefined} submitLabel={action === 'create' ? '创建' : revise ? '清空结果并修订计划' : title}
        onSubmitClick={() => void submit()} />
    </Stack>
  </DraggableModal>
}
