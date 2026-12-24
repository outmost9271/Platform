import { Group, SegmentedControl, Stack, Text } from '@mantine/core'
import { mdiViewColumnOutline, mdiViewListOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { writeProjects, type StageLayout } from '../api/projectApi'
import { useProjectMetadata } from '../hooks/useProjectMetadata'
import { useVersionedMutation } from '../hooks/useProjectMutation'

export function ProjectPreferences({ userId, onClose }: { userId: string; onClose: () => void }) {
  const text = useBilingualText()
  const { data, error, mutate, isValidating } = useProjectMetadata(userId)
  const [draft, setDraft] = useState<StageLayout>()
  const { run, busy, feedback } = useVersionedMutation()
  const selected = draft ?? data?.stageLayout
  const label = text('项目进展布局', 'Project progress layout')
  const canSave = !!data && data.userId === userId && !!selected && selected !== data.stageLayout

  function save() {
    if (!data || !canSave || error) return
    void run(async () => {
      const saved = await writeProjects<{ stageLayout: StageLayout }>('/stage-layout', { stageLayout: selected }, data.requestToken, 'put')
      if (saved.stageLayout !== selected) throw new Error('Unexpected layout')
      await mutate(current => current?.userId === userId ? { ...current, stageLayout: saved.stageLayout } : current, false)
      onClose()
    })
  }

  return <DraggableModal opened title={text('个人配置', 'Preferences')} onClose={onClose} busy={busy} size="md">
    {error || (data && data.userId !== userId) ? <ReadError error={error} loading={isValidating} retry={() => void mutate()} />
      : !data ? <WorkspacePending /> : <Stack gap="lg">
        <Stack gap="xs">
          <Text fw={600}>{label}</Text>
          <SegmentedControl<StageLayout> aria-label={label} fullWidth value={selected} onChange={setDraft} disabled={busy}
            data={[
              { value: 'horizontal', label: <Group component="span" gap={6} justify="center" wrap="nowrap">
                <Icon path={mdiViewColumnOutline} size={0.8} aria-hidden />{text('横向（默认）', 'Horizontal (default)')}</Group> },
              { value: 'vertical', label: <Group component="span" gap={6} justify="center" wrap="nowrap">
                <Icon path={mdiViewListOutline} size={0.8} aria-hidden />{text('纵向', 'Vertical')}</Group> },
            ]} />
          <Text size="sm" c="dimmed">{selected === 'horizontal'
            ? text('顶部并排展示各阶段及确认事项，下方显示阶段详情。', 'Stages and their checklists run across the top, with details below.')
            : text('阶段列在左侧，详细内容居中，确认事项在右侧。', 'Stages are on the left, details in the center and the checklist on the right.')}</Text>
        </Stack>
        {feedback}
        <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={onClose} cancelDisabled={busy}
          submitLabel={text('保存', 'Save')} saving={busy} submitDisabled={!canSave} onSubmitClick={save} />
      </Stack>}
  </DraggableModal>
}
