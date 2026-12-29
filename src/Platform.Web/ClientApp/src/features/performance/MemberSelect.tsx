import { Group, Text } from '@mantine/core'
import { mdiAccountOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useMemo } from 'react'
import { AppSelect } from '@Shared/ui/AppSelect'
import { incompletePlan, incompleteResult, total, type Cycle, type Row } from './model'

export function MemberSelect({ cycle, selfId, activeId, editedRows, showScores, select }: {
  cycle: Cycle
  selfId: string
  activeId: string
  editedRows: Row[] | null
  showScores: boolean
  select: (id: string) => void
}) {
  const members = useMemo(() => new Map(cycle.members.map((member) => [member.id, member])), [cycle.members])
  const choices = useMemo(() => cycle.members.map(({ id, name }) => ({
    value: id, label: id === selfId ? `${name}（本人）` : name,
  })), [cycle.members, selfId])
  return <AppSelect appearance="toolbar" w={220} aria-label="选择考核成员" allowDeselect={false}
    leftSection={<Icon path={mdiAccountOutline} size={0.85} aria-hidden />} value={activeId} data={choices}
    searchable={choices.length > 8} nothingFoundMessage="没有匹配的成员" openOnFocus={false}
    comboboxProps={{ width: showScores ? 384 : 320, position: 'bottom-start' }}
    onChange={(id) => { if (id && id !== activeId) select(id) }}
    renderOption={({ option }) => {
      const member = members.get(option.value)!
      const rows = member.id === activeId ? editedRows : member.rows
      const weight = rows && total(rows, 'weight')
      const pending = !rows || weight !== 100 || rows.some((row) => !row.weight || incompletePlan(row))
        ? '计划待完善' : showScores && rows.some(incompleteResult) ? '结果待完善' : ''
      return <>
        <Group gap="xs" wrap="nowrap">
          <Text size="sm" fw={600}>{option.label}</Text>
          {member.id === cycle.leaderId && <Text size="xs">组长</Text>}
          {pending && <Text ms="auto" size="xs">{pending}</Text>}
        </Group>
        <Group mt={2} gap="sm" fz="xs" c="dimmed">
          <span>{rows?.length ?? member.rows.length} 项</span>
          <span>权重 {weight === null ? '—' : `${weight}%`}</span>
          {showScores && <>
            <span>自评 {rows ? total(rows, 'selfScore') ?? '—' : '—'}</span>
            <span>上级 {rows ? total(rows, 'leaderScore') ?? '—' : '—'}</span>
          </>}
        </Group>
      </>
    }} />
}
