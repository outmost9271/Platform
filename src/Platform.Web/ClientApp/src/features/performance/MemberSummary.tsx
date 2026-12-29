import { Button, Group, Table, Text, Title } from '@mantine/core'
import { useLayoutEffect, useRef } from 'react'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { incompletePlan, incompleteResult, total, type Cycle, type Row } from './model'
import classes from './Performance.module.css'

export function MemberSummary({ cycle, selfId, activeId, editedRows, showScores, select, editRoster }: {
  cycle: Cycle
  selfId: string
  activeId: string
  editedRows: Row[] | null
  showScores: boolean
  select: (id: string) => void
  editRoster?: () => void
}) {
  const selected = useRef<HTMLTableRowElement>(null)
  useLayoutEffect(() => { selected.current?.scrollIntoView({ block: 'nearest' }) }, [activeId])
  return <section className={classes.summary} aria-label="成员汇总">
    <Group justify="space-between" mih={36} gap="xs">
      <Group gap="xs">
        <Title order={2} fz="var(--app-section-title-size)">成员汇总</Title>
        <Text size="sm" c="dimmed">{cycle.members.length} 人</Text>
      </Group>
      {editRoster && <Button variant="light" aria-haspopup="dialog" onClick={editRoster}>调整参与人</Button>}
    </Group>
    <div className={classes.scroll}>
      <BusinessTable variant="metrics" horizontalSpacing="xs" stickyHeader layout="fixed" className={classes.members}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col">成员</Table.Th>
          <Table.Th scope="col" ta="right" w="23%">权重</Table.Th>
          {showScores && <>
            <Table.Th scope="col" ta="right" w="20%">自评</Table.Th>
            <Table.Th scope="col" ta="right" w="20%">上级</Table.Th>
          </>}
        </Table.Tr></Table.Thead>
        <Table.Tbody>{cycle.members.map((member) => {
          const active = member.id === activeId
          const rows = active ? editedRows : member.rows
          const weight = rows && total(rows, 'weight')
          const pending = !rows || weight !== 100 || rows.some((row) => !row.weight || incompletePlan(row))
            ? '计划待完善' : showScores && rows.some(incompleteResult) ? '结果待完善' : ''
          const note = [member.id === cycle.leaderId && '组长', member.id === selfId && '本人', `${rows?.length ?? member.rows.length} 项`]
            .filter(Boolean).join(' · ')
          return <Table.Tr key={member.id} ref={active ? selected : undefined} data-selected={active || undefined}>
            <Table.Td>
              <TableTrigger aria-haspopup={false} aria-pressed={active} onClick={() => select(member.id)}>{member.name}</TableTrigger>
              <Text size="xs" c="dimmed" mt={2}>{note}</Text>
              {pending && <Text size="xs" c="dimmed">{pending}</Text>}
            </Table.Td>
            <Table.Td ta="right">{weight === null ? '—' : `${weight}%`}</Table.Td>
            {showScores && <>
              <Table.Td ta="right">{rows ? total(rows, 'selfScore') ?? '—' : '—'}</Table.Td>
              <Table.Td ta="right">{rows ? total(rows, 'leaderScore') ?? '—' : '—'}</Table.Td>
            </>}
          </Table.Tr>
        })}</Table.Tbody>
      </BusinessTable>
    </div>
    {showScores && <Text size="xs" c="dimmed">得分按已填项合计，未填写显示“—”。</Text>}
  </section>
}
