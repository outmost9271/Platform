import { Button, Group, Stack, Text } from '@mantine/core'
import { mdiContentCopy, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState, type ReactNode } from 'react'
import { AppSelect } from '@Shared/ui/AppSelect'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { AssessmentItems } from './AssessmentItems'
import {
  adoptSelfScores, amountError, canRemove, itemLimit, newItem, restoreInputs, total,
  type Cycle, type InputRow, type Member, type permissions, type Row, type Stage, type UpdateInputs,
} from './model'
import classes from './Performance.module.css'

type Sheet = {
  member: Member
  cycle: Cycle
  rights: ReturnType<typeof permissions>
  stage: Stage
  inputs: InputRow[]
  update: UpdateInputs
}

type Action = 'copy' | 'restore' | 'adopt'

function InputDialog({ action, sheet, close }: { action: Action; sheet: Sheet; close: () => void }) {
  const { inputs, stage, member, cycle, rights } = sheet
  const [sourceId, setSourceId] = useState<string | null>(null)
  const others = cycle.members.filter(({ id, rows }) => id !== member.id && rows.length)
  const source = others.find(({ id }) => id === sourceId)
  const restored = action === 'restore' && member.published ? restoreInputs(inputs, member.published, stage, rights.score) : null
  const full = source && source.rows.length + inputs.length > itemLimit
  const plan = stage === 'plan'
  const title = action === 'copy' ? '复制其他成员计划' : action === 'adopt' ? '采用自评得分' : `恢复已提交${plan ? '计划' : '结果'}`
  function apply() {
    if (action === 'copy' && source && !full) {
      const items = source.rows.map(newItem)
      sheet.update((rows) => [...rows, ...items])
    }
    if (action === 'restore' && restored) sheet.update(() => restored)
    if (action === 'adopt' && rights.score) sheet.update(adoptSelfScores)
    close()
  }
  return <DraggableModal opened title={title} onClose={close} size="md">
    <Stack>
      {action === 'copy' ? <>
        <AppSelect label="计划来源" data-autofocus allowDeselect={false} searchable nothingFoundMessage="没有匹配的成员"
          placeholder="选择已有计划的成员" value={sourceId} onChange={setSourceId}
          data={others.map(({ id, name, position, rows }) => ({ value: id, label: `${name}${position ? ` · ${position}` : ''}（${rows.length} 项）` }))}
          error={full ? `复制后超过 ${itemLimit} 项，请先减少现有项目。` : undefined} />
        <Text size="sm">仅追加计划字段，不复制完成情况及评分，也不会替换已有项目。</Text>
      </> : <Text size="sm">{action === 'adopt' ? '将已填写的自评得分填入对应的上级得分，覆盖原有评分。未自评的项目保持不变。'
        : plan ? '按已提交计划恢复项目和顺序，保留相同项目的结果。新增项目及其结果将被移除。'
          : `回填已提交的完成情况、自评得分${rights.score ? '和上级得分' : '，不改动上级得分'}。`}</Text>}
      {action === 'restore' && !restored && <Text size="sm">新项目已有上级得分，仅组长可移除，请联系组长恢复。</Text>}
      <Text size="sm" c="dimmed">本次操作只回填编辑区，须另点“保存”才会生效。</Text>
      <FormActions cancelLabel="取消" onCancel={close} submitLabel={action === 'copy' ? '追加计划' : '确认回填'}
        submitDisabled={action === 'copy' ? !source || full : action === 'restore' && !restored} onSubmitClick={apply} />
    </Stack>
  </DraggableModal>
}

function Totals({ rows, stage, count }: { rows: Row[] | null; stage: Stage; count: number }) {
  if (!rows) return <Text size="sm" c="red" role="alert">请检查计划和结果中的输入，数字须为非负数，最多两位小数。</Text>
  const weight = total(rows, 'weight')
  const self = total(rows, 'selfScore')
  const leader = total(rows, 'leaderScore')
  return <Group gap="sm" fz="sm">
    <Text size="sm" c="dimmed">共 {count} 项</Text>
    {stage === 'plan' ? <>
      <span>权重合计 <b>{weight === null ? '—' : `${weight}%`}</b></span>
      {(weight !== 100 || rows.some((row) => !row.weight)) && <Text size="xs" c="dimmed">提交时各项须大于 0，合计 100%</Text>}
    </> : <>
      <span>自评合计 <b>{self ?? '—'}</b></span>
      <span>上级合计 <b>{leader ?? '—'}</b></span>
      {Math.max(self ?? 0, leader ?? 0) > 100 && <Text size="xs" c="dimmed">合计超过 100 分，按实际得分计</Text>}
    </>}
  </Group>
}

export function PersonalSheet({ children, rows, dirty, saving, locked, discard, save, ...sheet }: Sheet & {
  children: ReactNode; rows: Row[] | null; dirty: boolean; saving: boolean; locked: boolean; discard: () => void; save: () => void
}) {
  const { member, cycle, rights, inputs, stage, update } = sheet
  const [dialog, setDialog] = useState<Action>()
  const scroll = useRef<HTMLDivElement>(null)
  const plan = stage === 'plan'
  const editable = rights[stage]
  const limitReached = inputs.length >= itemLimit
  const canCopy = cycle.members.some((other) => other.id !== member.id && other.rows.length)
  const canAdopt = inputs.some((row) => row.selfScore && row.selfScore !== row.leaderScore) &&
    inputs.every((row) => !amountError(row.selfScore, 'selfScore'))
  const replacesScore = inputs.some((row) => row.selfScore && row.leaderScore && row.selfScore !== row.leaderScore)
  const canRestore = member.published && (plan ? cycle.planSubmitted : cycle.resultSubmitted)
  const protectedItems = plan && editable && inputs.some((row) => !canRemove(row, rights.score))
  function add() {
    if (limitReached) return
    const item = newItem()
    update((current) => [...current, item])
    requestAnimationFrame(() => scroll.current?.querySelector<HTMLTextAreaElement>('tbody tr:last-child textarea')?.focus())
  }

  return <section className={classes.sheet} aria-label={`${member.name}的绩效表`}>
    <Group justify="space-between" gap="xs" mih={36}>
      <Group gap="xs" miw={0}>
        {children}
        {member.position && <Text size="sm" c="dimmed">{member.position}</Text>}
        {!editable && <Text size="sm" c="dimmed">只读</Text>}
      </Group>
      {editable && <Group gap="xs">
        {canRestore && <Button variant="default" aria-haspopup="dialog" onClick={() => setDialog('restore')}>
          恢复已提交{plan ? '计划' : '结果'}
        </Button>}
        {plan ? <>
          {canCopy && <Button variant="light" leftSection={<Icon path={mdiContentCopy} size={0.78} aria-hidden />}
            aria-haspopup="dialog" disabled={limitReached} onClick={() => setDialog('copy')}>复制成员计划</Button>}
          <Button variant="light" disabled={limitReached} leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />}
            onClick={add}>新增项目</Button>
        </> : rights.score && <Button variant="light" disabled={!canAdopt} aria-haspopup={replacesScore ? 'dialog' : undefined}
          onClick={() => replacesScore ? setDialog('adopt') : update(adoptSelfScores)}>采用自评</Button>}
      </Group>}
    </Group>
    {(protectedItems || (plan && editable && limitReached)) && <Text size="xs" c="dimmed">
      {protectedItems && '已填上级得分的项目仅组长可删除。'}{limitReached && `已达 ${itemLimit} 项上限。`}
    </Text>}
    <div className={classes.scroll} key={stage} ref={scroll} data-empty={!inputs.length || undefined}>
      <AssessmentItems rows={inputs} stage={stage} editable={editable} canScore={rights.score} update={update} />
    </div>
    <Group justify="space-between" gap="xs" className={classes.footer}>
      <Totals rows={rows} stage={stage} count={inputs.length} />
      {(editable || dirty) && <Group gap="xs">
        {dirty && <Text size="sm" c="dimmed">{editable ? '未保存' : '结果未保存'}</Text>}
        {dirty && <Button variant="default" onClick={discard}>撤销修改</Button>}
        <Button disabled={!dirty || !rows || locked} loading={saving} onClick={save}>保存</Button>
      </Group>}
    </Group>
    {dialog && <InputDialog action={dialog} sheet={sheet} close={() => setDialog(undefined)} />}
  </section>
}
