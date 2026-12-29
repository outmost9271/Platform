import { ActionIcon, Badge, Group, Stack, Text, Textarea, TextInput, Tooltip } from '@mantine/core'
import { mdiArrowDown, mdiArrowUp } from '@mdi/js'
import { Icon } from '@mdi/react'
import { memo } from 'react'
import { ConfirmRowAction } from '@Shared/ui/ConfirmRowAction'
import { Empty } from '@Shared/ui/Empty'
import { amountError, canRemove, textLimit, titleLimit, type InputRow, type Stage, type UpdateInputs } from './model'
import classes from './Performance.module.css'

const criteria = [
  ['requirement', '指标要求'], ['standard', '评分标准'], ['source', '数据来源'],
] as const

type ItemProps = { row: InputRow; editable: boolean; change: (patch: Partial<InputRow>) => void }

function PlanFields({ row, editable, change }: ItemProps) {
  return <div className={classes.criteria}>
    {criteria.map(([field, label]) => editable
      ? <Textarea key={field} label={label} autosize minRows={2} maxLength={textLimit} value={row[field]}
          onChange={(event) => change({ [field]: event.currentTarget.value })} />
      : <div key={field}>
          <Text size="sm" c="dimmed" mb={3}>{label}</Text>
          <Text size="sm" className={classes.prose}>{row[field] || '—'}</Text>
        </div>)}
  </div>
}

function ResultFields({ row, editable, canScore, change }: ItemProps & { canScore: boolean }) {
  const mismatch = row.selfScore !== '' && row.leaderScore !== '' && Number(row.selfScore) !== Number(row.leaderScore)
  return <div className={classes.result}>
    <PlanFields row={row} editable={false} change={change} />
    <Stack gap="xs" miw={0}>
      {editable ? <Textarea label="完成情况" autosize minRows={3} maxLength={textLimit} value={row.completion}
        onChange={(event) => change({ completion: event.currentTarget.value })} /> : <div>
        <Text size="sm" c="dimmed" mb={3}>完成情况</Text>
        <Text size="sm" className={classes.prose}>{row.completion || '—'}</Text>
      </div>}
      <div className={classes.scores}>
        {(['selfScore', 'leaderScore'] as const).map((field) => {
          const label = field === 'selfScore' ? '自评得分' : '上级得分'
          const error = amountError(row[field], field)
          const over = !error && row.weight !== '' && Number(row[field]) > Number(row.weight)
          return <div key={field}>
            {(field === 'selfScore' ? editable : canScore)
              ? <TextInput label={label} inputMode="decimal" value={row[field]} error={error}
                  onChange={(event) => change({ [field]: event.currentTarget.value })} />
              : <>
                  <Text size="sm" c="dimmed">{label}</Text>
                  <Text fw={600} mih={36} lh="36px">{row[field] || '—'}</Text>
                </>}
            {over && <Text c="dimmed" size="xs" mt={3}>高于本项权重</Text>}
          </div>
        })}
      </div>
      {mismatch && <Text size="xs" c="dimmed">本项得分不一致，提交前请核对。</Text>}
    </Stack>
  </div>
}

type Controls = { stage: Stage; editable: boolean; canScore: boolean; update: UpdateInputs }

// Editing one item should not remeasure dozens of other autosizing textareas.
const AssessmentItem = memo(function AssessmentItem({ row, index, count, stage, editable, canScore, update }:
  Controls & { row: InputRow; index: number; count: number }) {
  const editingPlan = stage === 'plan' && editable
  const number = index + 1
  const removable = canRemove(row, canScore)
  const change = (patch: Partial<InputRow>) => update((rows) => rows.map((item) => item.id === row.id ? { ...item, ...patch } : item))
  function move(to: number) {
    update((rows) => {
      const next = rows.slice()
      next.splice(to, 0, ...next.splice(index, 1))
      return next
    })
  }

  return (
    <section aria-label={`第 ${number} 项`} className={classes.item}>
      <Group align="flex-start" wrap="nowrap" gap="sm" mb="sm">
        <Badge color="gray" mt={editingPlan ? 34 : 2}>{number}</Badge>
        {editingPlan ? <>
          <Textarea label="考核项目" autosize minRows={1} flex={1} miw={0} maxLength={titleLimit} value={row.title}
            onChange={(event) => change({ title: event.currentTarget.value })} />
          <TextInput label="权重（%）" inputMode="decimal" w="7rem" value={row.weight} error={amountError(row.weight, 'weight')}
            onChange={(event) => change({ weight: event.currentTarget.value })} />
          <Group gap={6} mt={30} wrap="nowrap">
            {([-1, 1] as const).map((offset) => {
              const label = `${offset < 0 ? '上移' : '下移'}第 ${number} 项`
              const target = index + offset
              return <Tooltip key={offset} label={label}>
                <ActionIcon type="button" aria-label={label} disabled={target < 0 || target >= count}
                  onClick={(event) => {
                    const item = event.currentTarget.closest('section')
                    move(target)
                    requestAnimationFrame(() => item?.scrollIntoView({ block: 'nearest' }))
                  }}>
                  <Icon path={offset < 0 ? mdiArrowUp : mdiArrowDown} size={0.8} aria-hidden />
                </ActionIcon>
              </Tooltip>
            })}
            <ConfirmRowAction action="delete" label={removable ? `删除第 ${number} 项` : '已有上级得分，仅组长可删除'}
              disabled={!removable} message={`删除第 ${number} 项及其完成情况和评分？保存后生效。`}
              onConfirm={() => { if (removable) update((rows) => rows.filter((item) => item.id !== row.id)) }} />
          </Group>
        </> : <>
          <Text component="h3" m={0} fw={650} flex={1} className={classes.prose}>{row.title || '未填写考核项目'}</Text>
          <Text size="sm" c="dimmed">权重 {row.weight ? `${row.weight}%` : '—'}</Text>
        </>}
      </Group>
      {stage === 'plan' ? <PlanFields row={row} editable={editable} change={change} />
        : <ResultFields row={row} editable={editable} canScore={canScore} change={change} />}
    </section>
  )
})

export function AssessmentItems({ rows, ...controls }: Controls & { rows: InputRow[] }) {
  if (!rows.length) return <Empty appearance="panel" title="暂无考核项目"
    description={controls.stage === 'plan' && controls.editable ? '点击“新增项目”开始填写。' : undefined} />
  return rows.map((row, index) => <AssessmentItem key={row.id} row={row} index={index} count={rows.length} {...controls} />)
}
