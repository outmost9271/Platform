import { Menu, Table, Text, Textarea, TextInput, UnstyledButton } from '@mantine/core'
import { mdiArrowDown, mdiArrowUp, mdiChevronDown, mdiDeleteOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { memo, useRef } from 'react'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { useActionConfirmation } from '@Shared/ui/ConfirmRowAction'
import { Empty } from '@Shared/ui/Empty'
import { amountError, canRemove, textLimit, titleLimit, type InputRow, type Stage, type UpdateInputs } from './model'
import classes from './Performance.module.css'

const criteria = [
  ['requirement', '指标要求'], ['standard', '评分标准'], ['source', '数据来源'],
] as const
const scores = [['selfScore', '自评得分'], ['leaderScore', '上级得分']] as const

type Controls = { stage: Stage; editable: boolean; canScore: boolean; update: UpdateInputs }
type ItemProps = Controls & { row: InputRow; index: number; count: number }

function LineMenu({ row, index, count, update, canScore }: ItemProps) {
  const confirm = useActionConfirmation()
  const button = useRef<HTMLButtonElement>(null)
  const number = index + 1
  const removable = canRemove(row, canScore)
  function move(to: number) {
    update((rows) => {
      const next = rows.slice()
      next.splice(to, 0, ...next.splice(index, 1))
      return next
    })
    requestAnimationFrame(() => button.current?.closest('tr')?.scrollIntoView({ block: 'nearest' }))
  }
  return <Menu position="bottom-start" width="max-content" withinPortal>
    <Menu.Target>
      <UnstyledButton ref={button} className={classes.lineMenu} aria-label={`第 ${number} 项操作`}>
        {number}<Icon path={mdiChevronDown} size={0.68} aria-hidden />
      </UnstyledButton>
    </Menu.Target>
    <Menu.Dropdown>
      <Menu.Item leftSection={<Icon path={mdiArrowUp} size={0.78} />} disabled={index === 0} onClick={() => move(index - 1)}>上移</Menu.Item>
      <Menu.Item leftSection={<Icon path={mdiArrowDown} size={0.78} />} disabled={number === count} onClick={() => move(index + 1)}>下移</Menu.Item>
      <Menu.Item color="red" leftSection={<Icon path={mdiDeleteOutline} size={0.78} />} disabled={!removable}
        onClick={() => confirm({ action: 'delete', title: `删除第 ${number} 项`, message: '一并删除本项的完成情况和评分，保存后生效。',
          onConfirm: () => update((rows) => rows.filter((item) => item.id !== row.id)) })}>
        {removable ? '删除' : '已有上级得分，仅组长可删除'}
      </Menu.Item>
    </Menu.Dropdown>
  </Menu>
}

// Stable row keys keep the editor and its focus with the item when it moves.
const AssessmentItem = memo(function AssessmentItem(props: ItemProps) {
  const { row, index, stage, editable, canScore, update } = props
  const plan = stage === 'plan'
  const editPlan = plan && editable
  const mismatch = row.selfScore !== '' && row.leaderScore !== '' && Number(row.selfScore) !== Number(row.leaderScore)
  const change = (patch: Partial<InputRow>) => update((rows) => rows.map((item) => item.id === row.id ? { ...item, ...patch } : item))

  function textCell(field: 'title' | 'requirement' | 'standard' | 'source' | 'completion', label: string) {
    const editing = field === 'completion' ? editable : editPlan
    return <Table.Td key={field} data-field={field}>
      {editing ? <Textarea aria-label={label} autosize minRows={1} maxLength={field === 'title' ? titleLimit : textLimit}
        placeholder={`填写${label}`} value={row[field]} onChange={(event) => change({ [field]: event.currentTarget.value })} />
        : <div className={classes.value}>{row[field] || '—'}</div>}
    </Table.Td>
  }

  return <Table.Tr aria-label={`第 ${index + 1} 项`}>
    <Table.Td ta="center" c="dimmed">{editPlan ? <LineMenu {...props} /> : <div className={classes.value}>{index + 1}</div>}</Table.Td>
    {textCell('title', '考核项目')}
    <Table.Td ta="right">
      {editPlan ? <TextInput aria-label="权重（%）" inputMode="decimal" placeholder=" " rightSection="%" rightSectionWidth={24}
        value={row.weight} error={amountError(row.weight, 'weight')} onChange={(event) => change({ weight: event.currentTarget.value })} />
        : <div className={classes.value}>{row.weight ? `${row.weight}%` : '—'}</div>}
    </Table.Td>
    {criteria.map(([field, label]) => textCell(field, label))}
    {!plan && <>
      {textCell('completion', '完成情况')}
      {scores.map(([field, label]) => {
        const error = amountError(row[field], field)
        const over = !error && row.weight !== '' && Number(row[field]) > Number(row.weight)
        return <Table.Td key={field} ta="right">
          {(field === 'selfScore' ? editable : canScore)
            ? <TextInput aria-label={label} inputMode="decimal" placeholder="—" value={row[field]} error={error}
                onChange={(event) => change({ [field]: event.currentTarget.value })} />
            : <div className={classes.value}>{row[field] || '—'}</div>}
          {over && <Text c="dimmed" size="xs" mt={3}>高于本项权重</Text>}
          {field === 'leaderScore' && mismatch && <Text size="xs" c="dimmed" mt={3}>与自评不一致</Text>}
        </Table.Td>
      })}
    </>}
  </Table.Tr>
})

export function AssessmentItems({ rows, ...controls }: Controls & { rows: InputRow[] }) {
  const plan = controls.stage === 'plan'
  if (!rows.length) return <Empty appearance="panel" title="暂无考核项目"
    description={plan && controls.editable ? '点击“新增项目”开始填写。' : undefined} />
  return <BusinessTable layout="fixed" stickyHeader tabularNums aria-label={plan ? '考核计划' : '考核结果'}
    className={classes.ledger} horizontalSpacing={6} verticalSpacing={8} miw={plan ? 840 : 1140}>
    <Table.Thead><Table.Tr>
      <Table.Th scope="col" w={64} ta="center">序号</Table.Th>
      <Table.Th scope="col" w={plan ? '18%' : '12%'}>考核项目</Table.Th>
      <Table.Th scope="col" w={plan ? 104 : 80} ta="right">权重</Table.Th>
      {criteria.map(([field, label]) => <Table.Th scope="col" key={field} w={field === 'source' ? plan ? '16%' : '10%' : undefined}>
        {label}
      </Table.Th>)}
      {!plan && <>
        <Table.Th scope="col" w="20%">完成情况</Table.Th>
        {scores.map(([field, label]) => <Table.Th key={field} scope="col" ta="right" w={108}>{label}</Table.Th>)}
      </>}
    </Table.Tr></Table.Thead>
    <Table.Tbody>
      {rows.map((row, index) => <AssessmentItem key={row.id} row={row} index={index} count={rows.length} {...controls} />)}
    </Table.Tbody>
  </BusinessTable>
}
